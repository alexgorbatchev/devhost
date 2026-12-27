use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver},
    },
    time::{Duration, Instant},
};

use super::resolve::ResolvedService;
use crate::{
    cliout::ServiceOutput,
    manifest::{Inputs, resolve_watch_path},
};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

const DEBOUNCE: Duration = Duration::from_millis(200);
/// How long after its events settle a watched directory gets its last look. macOS FSEvents can drop an event
/// beside one it delivers while `fseventsd` is overloaded.
const RECHECK_DELAY: Duration = Duration::from_secs(2);
static LIMIT_WARNING: AtomicBool = AtomicBool::new(false);
const EXCLUDED: &[&str] = &[
    ".git",
    "node_modules",
    "vendor",
    ".next",
    ".tmp",
    "dist",
    "target",
    ".workspaces",
    ".shadow",
    ".agents",
    "build",
];

struct ServiceWatch {
    watcher: RecommendedWatcher,
    events: Receiver<notify::Result<Event>>,
    /// Every directory and single file registered with the watcher.
    watched: BTreeSet<PathBuf>,
    pending: Option<Instant>,
}

impl ServiceWatch {
    fn add_tree(&mut self, root: &Path, output: &ServiceOutput, label: &str) -> Result<(), String> {
        add_tree(&mut self.watcher, &mut self.watched, root, output, label)
    }

    /// The registered path whose snapshot shows a change at `path`: its directory, or a file watched by itself.
    fn registered(&self, path: &Path) -> Option<PathBuf> {
        path.parent()
            .into_iter()
            .chain([path])
            .find(|candidate| self.watched.contains(*candidate))
            .map(Path::to_path_buf)
    }
}

/// What a watched entry looked like. A subdirectory has no content stamp, because changes inside it, such as
/// those in an ignored directory, are not changes to its parent.
#[derive(Debug, PartialEq, Eq)]
struct EntryStamp {
    inode: u64,
    mode: u32,
    content: Option<ContentStamp>,
}

#[derive(Debug, PartialEq, Eq)]
struct ContentStamp {
    len: u64,
    modified: (i64, i64),
    changed: (i64, i64),
}

impl EntryStamp {
    fn new(info: &fs::Metadata) -> Self {
        use std::os::unix::fs::MetadataExt;

        Self {
            inode: info.ino(),
            mode: info.mode(),
            content: (!info.is_dir()).then(|| ContentStamp {
                len: info.len(),
                modified: (info.mtime(), info.mtime_nsec()),
                changed: (info.ctime(), info.ctime_nsec()),
            }),
        }
    }
}

/// A watched path and, for a directory, its direct entries.
type EntrySnapshot = BTreeMap<PathBuf, EntryStamp>;

fn snapshot_entries(path: &Path) -> EntrySnapshot {
    let mut entries = EntrySnapshot::new();
    if let Ok(info) = fs::metadata(path) {
        entries.insert(path.to_path_buf(), EntryStamp::new(&info));
        if info.is_dir() {
            for entry in fs::read_dir(path).into_iter().flatten().flatten() {
                if let Ok(info) = entry.metadata() {
                    entries.insert(entry.path(), EntryStamp::new(&info));
                }
            }
        }
    }
    entries
}

/// A watched path that had an event: how it last looked, and when to look again.
struct RecentPath {
    entries: EntrySnapshot,
    rechecks: Vec<Instant>,
}

pub(crate) struct ServiceWatches {
    watches: BTreeMap<String, ServiceWatch>,
    /// Watched paths that had events, by service. They outlive a restart, so a late event for a change the
    /// restarted service already loaded is recognized.
    recent: BTreeMap<String, BTreeMap<PathBuf, RecentPath>>,
    #[cfg(test)]
    snapshots: usize,
    dirty: Arc<Mutex<BTreeSet<String>>>,
    output: ServiceOutput,
}

impl ServiceWatches {
    pub fn new(dirty: Arc<Mutex<BTreeSet<String>>>, output: ServiceOutput) -> Self {
        Self {
            watches: BTreeMap::new(),
            recent: BTreeMap::new(),
            #[cfg(test)]
            snapshots: 0,
            dirty,
            output,
        }
    }

    pub fn start(&mut self, service: &ResolvedService, label: &str) -> Result<(), String> {
        self.stop(&service.name);
        if service.watch.is_empty() {
            self.recent.remove(&service.name);
            return Ok(());
        }
        let (tx, events) = mpsc::channel();
        let watcher =
            notify::recommended_watcher(tx).map_err(|e| format!("create fsnotify watcher: {e}"))?;
        let mut watch = ServiceWatch {
            watcher,
            events,
            watched: BTreeSet::new(),
            pending: None,
        };
        for raw in &service.watch {
            let path = resolve_watch_path(&service.cwd, raw);
            match fs::metadata(&path) {
                Ok(info) if info.is_dir() => watch.add_tree(&path, &self.output, label)?,
                Ok(_) => add_path(
                    &mut watch.watcher,
                    &mut watch.watched,
                    &path,
                    &self.output,
                    label,
                )?,
                Err(_) => self.output.warn(
                    label,
                    &format!(
                        "watch path {:?} for service {} does not exist",
                        path, service.name
                    ),
                ),
            }
        }
        // The service starts after this, so it loads every change made until now.
        if let Some(recent) = self.recent.get_mut(&service.name) {
            recent.retain(|path, _| watch.watched.contains(path));
            for (path, look) in recent {
                look.entries = snapshot_entries(path);
            }
        }
        self.watches.insert(service.name.clone(), watch);
        Ok(())
    }

    pub fn stop(&mut self, name: &str) {
        self.watches.remove(name);
        self.clear_dirty(name);
    }

    pub fn clear_dirty(&mut self, name: &str) {
        if let Some(watch) = self.watches.get_mut(name) {
            watch.pending = None;
        }
        self.dirty.lock().expect("dirty services").remove(name);
    }

    pub fn poll(&mut self, label: &str) {
        self.poll_at(label, Instant::now());
    }

    fn poll_at(&mut self, label: &str, now: Instant) {
        for (name, watch) in &mut self.watches {
            let mut touched = BTreeSet::new();
            while let Ok(event) = watch.events.try_recv() {
                match event {
                    Ok(event) if !matches!(event.kind, EventKind::Access(_)) => {
                        if matches!(event.kind, EventKind::Create(_)) {
                            for path in &event.paths {
                                if path.is_dir() {
                                    let _ = watch.add_tree(path, &self.output, label);
                                }
                            }
                        }
                        // An event no snapshot covers, such as a rescan notice, always counts as a change.
                        if event.paths.is_empty() {
                            watch.pending = Some(now + DEBOUNCE);
                        }
                        for path in &event.paths {
                            match watch.registered(path) {
                                Some(path) => {
                                    touched.insert(path);
                                }
                                None => watch.pending = Some(now + DEBOUNCE),
                            }
                        }
                    }
                    Ok(_) => {}
                    Err(error) => watch_error(
                        &self.output,
                        label,
                        &format!("watcher error for service {name}: {error}"),
                    ),
                }
            }
            if !touched.is_empty() {
                let recent = self.recent.entry(name.clone()).or_default();
                for path in touched {
                    let entries = snapshot_entries(&path);
                    #[cfg(test)]
                    {
                        self.snapshots += 1;
                    }
                    // A late event for a change an earlier look already found changes nothing.
                    if recent.get(&path).is_none_or(|look| look.entries != entries) {
                        watch.pending = Some(now + DEBOUNCE);
                    }
                    let rechecks = vec![now + DEBOUNCE, now + DEBOUNCE + RECHECK_DELAY];
                    recent.insert(path, RecentPath { entries, rechecks });
                }
            }
            for (path, look) in self.recent.get_mut(name).into_iter().flatten() {
                if look.rechecks.first().is_none_or(|due| now < *due) {
                    continue;
                }
                look.rechecks.retain(|due| now < *due);
                let entries = snapshot_entries(path);
                #[cfg(test)]
                {
                    self.snapshots += 1;
                }
                if look.entries != entries {
                    look.entries = entries;
                    watch.pending.get_or_insert(now + DEBOUNCE);
                }
            }
            if watch.pending.is_some_and(|deadline| now >= deadline) {
                watch.pending = None;
                self.dirty
                    .lock()
                    .expect("dirty services")
                    .insert(name.clone());
            }
        }
    }
}

fn add_tree(
    watcher: &mut RecommendedWatcher,
    watched: &mut BTreeSet<PathBuf>,
    root: &Path,
    output: &ServiceOutput,
    label: &str,
) -> Result<(), String> {
    if root
        .file_name()
        .is_some_and(|name| EXCLUDED.iter().any(|excluded| name == *excluded))
    {
        return Ok(());
    }
    add_path(watcher, watched, root, output, label)?;
    for entry in fs::read_dir(root).map_err(|e| format!("add watch path {root:?}: {e}"))? {
        let entry = entry.map_err(|e| format!("add watch path {root:?}: {e}"))?;
        if entry
            .file_type()
            .map_err(|e| format!("stat watched entry: {e}"))?
            .is_dir()
        {
            add_tree(watcher, watched, &entry.path(), output, label)?;
        }
    }
    Ok(())
}

fn add_path(
    watcher: &mut RecommendedWatcher,
    watched: &mut BTreeSet<PathBuf>,
    path: &Path,
    output: &ServiceOutput,
    label: &str,
) -> Result<(), String> {
    match watcher.watch(path, RecursiveMode::NonRecursive) {
        Ok(()) => {
            watched.insert(path.to_path_buf());
            Ok(())
        }
        Err(error) if is_limit(&error.to_string()) => {
            watch_error(output, label, &error.to_string());
            Ok(())
        }
        Err(error) => Err(format!("add watch path {path:?}: {error}")),
    }
}

fn is_limit(error: &str) -> bool {
    let error = error.to_lowercase();
    ["no space left on device", "too many open files", "limit"]
        .iter()
        .any(|s| error.contains(s))
}

fn watch_error(output: &ServiceOutput, label: &str, error: &str) {
    if !is_limit(error) {
        output.warn(label, error);
        return;
    }
    if !LIMIT_WARNING.swap(true, Ordering::Relaxed) {
        output.warn(
            label,
            "File watching limit reached (no space left on device or too many open files).",
        );
        output.warn(
            label,
            "To increase watch limits, run: `sudo sysctl -w fs.inotify.max_user_watches=524288`",
        );
    }
}

/// How often an input watch compares its files with the last reload, so a change the operating system never
/// reported still reloads. macOS FSEvents can drop events without a notice while `fseventsd` is overloaded.
const INPUT_SCAN_INTERVAL: Duration = Duration::from_secs(2);

/// What an input file looked like: any write or replacement changes it.
#[derive(Clone, Debug, PartialEq, Eq)]
struct FileStamp {
    inode: u64,
    len: u64,
    modified: Option<std::time::SystemTime>,
}

/// The inputs as they stand: the directories to watch, and every input file or include match.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct InputSnapshot {
    directories: BTreeSet<PathBuf>,
    files: BTreeMap<PathBuf, Option<FileStamp>>,
}

impl InputSnapshot {
    fn take(inputs: &Inputs) -> Result<Self, String> {
        use std::os::unix::fs::MetadataExt;

        let stamp = |path: &Path| {
            fs::metadata(path).ok().map(|info| FileStamp {
                inode: info.ino(),
                len: info.len(),
                modified: info.modified().ok(),
            })
        };
        let mut snapshot = Self::default();
        for file in &inputs.files {
            add_existing_parent(&mut snapshot.directories, file.parent());
            snapshot.files.insert(file.clone(), stamp(file));
        }
        for pattern in &inputs.patterns {
            for entry in glob::glob(pattern)
                .map_err(|e| format!("watch include pattern {pattern}: {e}"))?
                .flatten()
            {
                let stamp = stamp(&entry);
                snapshot.files.insert(entry, stamp);
            }
            let mut parent = Path::new(pattern).parent();
            while let Some(path) = parent {
                let raw = path.to_string_lossy();
                for entry in glob::glob(&raw)
                    .map_err(|e| format!("watch include pattern {pattern}: {e}"))?
                    .flatten()
                {
                    add_existing_parent(&mut snapshot.directories, Some(&entry));
                }
                if !raw.contains(['*', '?', '[']) {
                    add_existing_parent(&mut snapshot.directories, Some(path));
                    break;
                }
                parent = path.parent();
            }
        }
        Ok(snapshot)
    }
}

pub(crate) struct InputWatch {
    watcher: RecommendedWatcher,
    events: Receiver<notify::Result<Event>>,
    pub inputs: Inputs,
    pending: Option<Instant>,
    /// The inputs as they stood when the last reload was handed out, before it read them.
    applied: InputSnapshot,
    /// The inputs as they stood at the last look, so one change starts one debounce.
    seen: InputSnapshot,
    scan_interval: Duration,
    next_scan: Instant,
}

impl InputWatch {
    pub fn new(inputs: Inputs) -> Result<Self, String> {
        let (tx, events) = mpsc::channel();
        let watcher =
            notify::recommended_watcher(tx).map_err(|e| format!("watch manifest: {e}"))?;
        let mut result = Self {
            watcher,
            events,
            inputs: Inputs::default(),
            pending: None,
            applied: InputSnapshot::default(),
            seen: InputSnapshot::default(),
            scan_interval: INPUT_SCAN_INTERVAL,
            next_scan: Instant::now() + INPUT_SCAN_INTERVAL,
        };
        result.update(inputs)?;
        Ok(result)
    }

    pub fn update(&mut self, inputs: Inputs) -> Result<(), String> {
        let mut current = InputSnapshot::take(&inputs)?;
        // Keep the last reload's stamp for known files. A new glob match can appear
        // after the manifest reader returned, so only baseline new files it reported.
        current.files.retain(|path, stamp| {
            if let Some(applied) = self.applied.files.get(path) {
                stamp.clone_from(applied);
                true
            } else {
                inputs.files.contains(path)
            }
        });
        let directories = current.directories.clone();
        let previous: BTreeSet<_> = self
            .watcher
            .watched_paths()
            .map_err(|e| format!("list manifest watches: {e}"))?
            .into_iter()
            .map(|watch| watch.path)
            .collect();
        for path in directories.difference(&previous) {
            self.watcher
                .watch(path, RecursiveMode::NonRecursive)
                .map_err(|e| format!("watch manifest directory {}: {e}", path.display()))?;
        }
        for path in previous.difference(&directories) {
            // Removing/replacing a watched directory may already retire its OS watch.
            let _ = self.watcher.unwatch(path);
        }
        self.inputs = inputs;
        self.seen = current.clone();
        self.applied = current;
        Ok(())
    }

    pub fn check(&mut self) {
        self.pending = Some(Instant::now() + DEBOUNCE);
    }

    pub fn poll(&mut self) -> Result<bool, String> {
        let mut reported = false;
        while let Ok(event) = self.events.try_recv() {
            let event = event.map_err(|e| format!("manifest watcher: {e}"))?;
            if matches!(
                event.kind,
                EventKind::Create(_)
                    | EventKind::Remove(_)
                    | EventKind::Modify(
                        notify::event::ModifyKind::Data(_)
                            | notify::event::ModifyKind::Name(_)
                            | notify::event::ModifyKind::Any
                            | notify::event::ModifyKind::Other
                    )
            ) && event
                .paths
                .iter()
                .any(|path| self.matches(path, &event.kind))
            {
                reported = true;
            }
        }
        let now = Instant::now();
        if reported || now >= self.next_scan {
            self.next_scan = now + self.scan_interval;
            let current = InputSnapshot::take(&self.inputs)?;
            // A late event for a change the last reload already read changes nothing.
            if current != self.applied && current != self.seen {
                self.check();
            }
            self.seen = current;
        }
        if self
            .pending
            .is_some_and(|deadline| Instant::now() >= deadline)
        {
            self.pending = None;
            self.applied = InputSnapshot::take(&self.inputs)?;
            self.seen = self.applied.clone();
            Ok(true)
        } else {
            Ok(false)
        }
    }

    fn matches(&self, path: &Path, kind: &EventKind) -> bool {
        let directory = fs::metadata(path).map_or(true, |info| info.is_dir());
        if directory
            && matches!(
                kind,
                EventKind::Modify(
                    notify::event::ModifyKind::Data(_) | notify::event::ModifyKind::Metadata(_)
                )
            )
        {
            return false;
        }
        if self
            .inputs
            .files
            .iter()
            .any(|file| file == path || directory && file.starts_with(path))
        {
            return true;
        }
        for pattern in &self.inputs.patterns {
            let mut prefix = Some(Path::new(pattern));
            while let Some(candidate) = prefix {
                let raw = candidate.to_string_lossy();
                let options = glob::MatchOptions {
                    require_literal_separator: true,
                    ..Default::default()
                };
                if glob::Pattern::new(&raw).is_ok_and(|p| p.matches_path_with(path, options)) {
                    return true;
                }
                if !directory {
                    break;
                }
                if !raw.contains(['*', '?', '[']) {
                    if candidate.starts_with(path) {
                        return true;
                    }
                    break;
                }
                prefix = candidate.parent();
            }
        }
        false
    }
}

fn add_existing_parent(directories: &mut BTreeSet<PathBuf>, mut path: Option<&Path>) {
    while let Some(candidate) = path {
        if candidate.is_dir() {
            directories.insert(candidate.to_path_buf());
            return;
        }
        path = candidate.parent();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    /// How long a test waits for a reload. The input scan finds a change within one scan
    /// interval even when FSEvents reports it late or never, so this only bounds a hang.
    const EVENT_WAIT: Duration = Duration::from_secs(10);

    /// A service's watches fed only by the events a test sends, on a clock the test advances.
    struct WatchedService {
        watches: ServiceWatches,
        service: ResolvedService,
        sender: mpsc::Sender<notify::Result<Event>>,
        now: Instant,
    }

    impl WatchedService {
        fn new(cwd: &Path, watch: &str) -> Self {
            let mut service = crate::services::serve::external_service(
                cwd.to_path_buf(),
                "api",
                "127.0.0.1",
                1,
                Vec::new(),
            );
            service.watch = vec![watch.to_owned()];
            let (output, _) = crate::cliout::capture::combined(cli_command_kit::Mode::Agent);
            let mut result = Self {
                watches: ServiceWatches::new(Arc::default(), output),
                service,
                sender: mpsc::channel().0,
                now: Instant::now(),
            };
            result.restart();
            result
        }

        fn restart(&mut self) {
            self.watches.start(&self.service, "stack").unwrap();
            let (sender, events) = mpsc::channel();
            self.sender = sender;
            let watch = self.watches.watches.get_mut(&self.service.name).unwrap();
            watch.events = events;
        }

        fn report(&mut self, path: &Path) {
            let kind = EventKind::Modify(notify::event::ModifyKind::Data(
                notify::event::DataChange::Content,
            ));
            self.sender
                .send(Ok(Event::new(kind).add_path(path.to_path_buf())))
                .unwrap();
            self.watches.poll_at("stack", self.now);
        }

        /// Polls through `time` and counts the marks, clearing each as a restart request does.
        fn marks(&mut self, time: Duration) -> usize {
            let until = self.now + time;
            let mut marks = 0;
            while self.now < until {
                self.now += Duration::from_millis(100);
                self.watches.poll_at("stack", self.now);
                if !self.watches.dirty.lock().unwrap().is_empty() {
                    marks += 1;
                    self.watches.clear_dirty(&self.service.name);
                }
            }
            marks
        }
    }

    #[test]
    fn service_watch_finds_a_write_dropped_beside_a_delivered_event_exactly_once() {
        let root = tempfile::tempdir().unwrap();
        let (delivered, dropped) = (root.path().join("a.js"), root.path().join("b.js"));
        fs::write(&delivered, "initial").unwrap();
        fs::write(&dropped, "initial").unwrap();
        let mut service = WatchedService::new(root.path(), ".");

        // Both writes land before the first look: one mark covers them.
        fs::write(&delivered, "first edit").unwrap();
        fs::write(&dropped, "first edit").unwrap();
        service.report(&delivered);
        assert_eq!(service.marks(Duration::from_secs(5)), 1);

        // The dropped write lands after the delivered one already marked the service.
        fs::write(&delivered, "second edit!").unwrap();
        service.report(&delivered);
        assert_eq!(service.marks(Duration::from_millis(500)), 1);
        fs::write(&dropped, "second edit!").unwrap();
        assert_eq!(service.marks(Duration::from_secs(5)), 1);

        // Its event arrives late, before and after the service restarts.
        service.report(&dropped);
        assert_eq!(service.marks(Duration::from_secs(5)), 0);
        service.restart();
        service.report(&dropped);
        assert_eq!(service.marks(Duration::from_secs(5)), 0);

        // The next edit still marks the service.
        fs::write(&dropped, "the third edit").unwrap();
        service.report(&dropped);
        assert_eq!(service.marks(Duration::from_secs(5)), 1);
    }

    #[test]
    fn service_watch_restart_loads_changes_made_before_it() {
        let root = tempfile::tempdir().unwrap();
        let (delivered, dropped) = (root.path().join("a.js"), root.path().join("b.js"));
        let mut service = WatchedService::new(root.path(), ".");
        fs::write(&delivered, "edit").unwrap();
        service.report(&delivered);
        assert_eq!(service.marks(Duration::from_millis(500)), 1);
        fs::write(&dropped, "written before the restart").unwrap();
        service.restart();
        assert_eq!(service.marks(Duration::from_secs(5)), 0);
    }

    #[test]
    fn service_watch_scans_only_recently_changed_directories() {
        let root = tempfile::tempdir().unwrap();
        for directory in ["edited/node_modules", "idle"] {
            fs::create_dir_all(root.path().join(directory)).unwrap();
        }
        let mut service = WatchedService::new(root.path(), ".");
        assert_eq!(service.marks(Duration::from_secs(60)), 0);
        assert_eq!(service.watches.snapshots, 0);

        let file = root.path().join("edited/a.js");
        fs::write(&file, "edit").unwrap();
        service.report(&file);
        // Changes inside an ignored directory are not changes to the directory that holds it.
        fs::write(root.path().join("edited/node_modules/b.js"), "ignored").unwrap();
        assert_eq!(service.marks(Duration::from_secs(60)), 1);
        // One look for the event, one when it settled, and the last one two seconds later.
        assert_eq!(service.watches.snapshots, 3);
        let recent = &service.watches.recent[&service.service.name];
        assert!(recent.keys().eq([&root.path().join("edited")]));
    }

    #[test]
    fn service_watch_of_one_file_ignores_its_siblings() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("server.js");
        fs::write(&file, "initial").unwrap();
        let mut service = WatchedService::new(root.path(), "server.js");
        fs::write(&file, "an edit").unwrap();
        service.report(&file);
        assert_eq!(service.marks(Duration::from_millis(500)), 1);
        fs::write(root.path().join("sibling.js"), "unwatched").unwrap();
        assert_eq!(service.marks(Duration::from_secs(5)), 0);
    }

    fn changed(watch: &mut InputWatch) {
        let until = Instant::now() + EVENT_WAIT;
        while Instant::now() < until {
            if watch.poll().unwrap() {
                return;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("filesystem change did not trigger reload");
    }

    #[test]
    fn manifest_watch_recovers_missing_parents_and_atomic_file_replacement() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("config/deep/config.toml");
        let inputs = Inputs {
            files: vec![path.clone()],
            patterns: Vec::new(),
        };
        let mut watch = InputWatch::new(inputs.clone()).unwrap();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "initial").unwrap();
        changed(&mut watch);
        watch.update(inputs.clone()).unwrap();
        let replacement = path.with_extension("tmp");
        fs::write(&replacement, "replacement").unwrap();
        fs::rename(replacement, &path).unwrap();
        changed(&mut watch);
        assert_eq!(fs::read_to_string(&path).unwrap(), "replacement");
        fs::remove_dir_all(root.path().join("config")).unwrap();
        changed(&mut watch);
        watch.update(inputs.clone()).unwrap();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "recreated").unwrap();
        changed(&mut watch);
        watch.update(inputs).unwrap();
        fs::write(&path, "edited again").unwrap();
        changed(&mut watch);
    }

    #[test]
    fn manifest_watch_reloads_changes_the_watcher_never_reports_exactly_once() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("config.toml");
        fs::write(&path, "initial").unwrap();
        let inputs = Inputs {
            files: vec![path.clone()],
            patterns: Vec::new(),
        };
        let mut watch = InputWatch::new(inputs.clone()).unwrap();
        // The operating system reports nothing: FSEvents drops events while fseventsd is overloaded.
        let (sender, events) = mpsc::channel();
        watch.events = events;
        watch.scan_interval = Duration::from_millis(20);
        fs::write(&path, "edited").unwrap();
        changed(&mut watch);

        // The late event for the change the reload already read starts no second reload.
        watch.update(inputs.clone()).unwrap();
        sender
            .send(Ok(Event::new(EventKind::Modify(
                notify::event::ModifyKind::Data(notify::event::DataChange::Content),
            ))
            .add_path(path.clone())))
            .unwrap();
        assert!(!watch.poll().unwrap());
        assert!(watch.pending.is_none());

        // A save made while the reload reads the inputs reloads again afterwards.
        fs::write(&path, "first save").unwrap();
        changed(&mut watch);
        fs::write(&path, "saved during the reload").unwrap();
        watch.update(inputs).unwrap();
        changed(&mut watch);
    }

    #[test]
    fn manifest_watch_reloads_new_include_matches_created_during_reload() {
        let root = tempfile::tempdir().unwrap();
        let first = root.path().join("first.toml");
        fs::write(&first, "initial").unwrap();
        let inputs = Inputs {
            files: vec![first.clone()],
            patterns: vec![root.path().join("*.toml").display().to_string()],
        };
        let mut watch = InputWatch::new(inputs.clone()).unwrap();
        let (_sender, events) = mpsc::channel();
        watch.events = events;
        watch.scan_interval = Duration::from_millis(20);

        fs::write(&first, "edited").unwrap();
        changed(&mut watch);
        let second = root.path().join("second.toml");
        fs::write(&second, "created after the reload read its inputs").unwrap();
        watch.update(inputs).unwrap();
        changed(&mut watch);
        assert!(watch.applied.files.contains_key(&second));
    }

    #[test]
    fn manifest_watch_ignores_permission_metadata_events() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("config.toml");
        fs::write(&path, "initial").unwrap();
        let mut watch = InputWatch::new(Inputs {
            files: vec![path.clone()],
            patterns: Vec::new(),
        })
        .unwrap();
        // FSEvents can deliver pre-watch create/write events after registration.
        // Exercise the metadata contract without treating those as chmod events.
        let (sender, events) = mpsc::channel();
        watch.events = events;
        sender
            .send(Ok(Event::new(EventKind::Modify(
                notify::event::ModifyKind::Metadata(notify::event::MetadataKind::Permissions),
            ))
            .add_path(path)))
            .unwrap();
        assert!(!watch.poll().unwrap());
        assert!(watch.pending.is_none());
    }

    #[test]
    fn include_patterns_match_later_patterns_and_nested_membership() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir(root.path().join("one")).unwrap();
        let inputs = Inputs {
            files: Vec::new(),
            patterns: vec![
                root.path().join("one/*.toml").display().to_string(),
                root.path().join("two/*/*.toml").display().to_string(),
            ],
        };
        let mut watch = InputWatch::new(inputs.clone()).unwrap();
        fs::create_dir_all(root.path().join("two/nested")).unwrap();
        changed(&mut watch);
        watch.update(inputs.clone()).unwrap();
        let file = root.path().join("two/nested/service.toml");
        fs::write(&file, "service").unwrap();
        changed(&mut watch);
        fs::remove_file(&file).unwrap();
        changed(&mut watch);
        watch.update(Inputs::default()).unwrap();
        // Retired inputs leave nothing watched, and a late event for them no longer matches.
        assert!(watch.watcher.watched_paths().unwrap().is_empty());
        fs::write(&file, "retired").unwrap();
        assert!(!watch.matches(&file, &EventKind::Create(notify::event::CreateKind::File)));
    }
}
