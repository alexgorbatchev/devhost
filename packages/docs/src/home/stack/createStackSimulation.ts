import { INITIAL_HOSTS, PRIMARY_SERVICE, SERVICES, STACK_NAME } from "./constants";
import { describeHostProblem } from "./describeHostProblem";
import { listStartOrder } from "./listStartOrder";
import type {
  CancelTimer,
  ILogLine,
  IServiceDefinition,
  IServiceState,
  IStackSimulation,
  IStackSimulationOptions,
  IStackState,
  LaunchReport,
  LogLevel,
  ServiceHosts,
  ServiceName,
} from "./types";

const startupDelay = 700;
const retainedLines = 80;
const firstProcessId = 48211;
const allServices: ServiceName[] = SERVICES.map((service) => service.name);

// A stack that behaves as devhost documents it, with timers in place of processes. Log lines use devhost's wording.
export function createStackSimulation({ schedule, onChange }: IStackSimulationOptions): IStackSimulation {
  let nextProcessId = firstProcessId;
  let nextLineId = 0;
  let cancelLaunch: CancelTimer | undefined;
  // Services still to launch, and what to report once the last of them is ready.
  let queue: ServiceName[] = [];
  let reports: LaunchReport[] = [];
  let state: IStackState = createStoppedState();

  const update = (change: Partial<IStackState>): void => {
    state = { ...state, ...change };
    onChange(state);
  };
  const append = (line: Omit<ILogLine, "id">): void => {
    update({ log: [...state.log, { ...line, id: nextLineId++ }].slice(-retainedLines) });
  };
  const report = (source: string, text: string, level: LogLevel = "INFO"): void => append({ source, level, text });
  const setService = (name: ServiceName, change: Partial<IServiceState>): void => {
    update({ services: { ...state.services, [name]: { ...state.services[name], ...change } } });
  };
  const reportUrls = (): void => {
    for (const name of allServices) {
      report(name, `https://${state.hosts[name]}.localhost${name === PRIMARY_SERVICE ? " (primary)" : ""}`);
    }
  };

  const launchNext = (): void => {
    const [name] = queue;
    if (name === undefined) {
      cancelLaunch = undefined;
      const finished = reports;
      reports = [];
      finished.forEach((finish) => finish());
      return;
    }
    const processId = nextProcessId;
    nextProcessId += 18;
    setService(name, { phase: "starting", processId });
    cancelLaunch = schedule(() => {
      queue = queue.slice(1);
      report(`${name}:${processId}`, `listening on :${readDefinition(name).port}`);
      setService(name, { phase: "ready" });
      launchNext();
    }, startupDelay);
  };
  const launch = (names: readonly ServiceName[], finish?: LaunchReport): void => {
    names.forEach((name) => setService(name, { phase: "starting" }));
    if (finish !== undefined) reports.push(finish);
    queue = [...queue, ...listStartOrder(names).filter((name) => !queue.includes(name))];
    if (cancelLaunch === undefined) launchNext();
  };

  return {
    start: () => {
      if (allServices.some((name) => state.services[name].phase !== "stopped")) return;
      append({ text: "devhost start" });
      launch(allServices, reportUrls);
    },
    stop: () => {
      cancelLaunch?.();
      cancelLaunch = undefined;
      queue = [];
      reports = [];
      allServices.forEach((name) => setService(name, { phase: "stopped" }));
      report(STACK_NAME, "Stack stopped.");
    },
    crash: (name) => {
      const { phase, processId } = state.services[name];
      if (phase !== "ready") return;
      report(`${name}:${processId}`, readDefinition(name).crashMessage, "ERROR");
      report(name, "Exited with code 1; devhost is waiting for a restart.", "ERROR");
      setService(name, { phase: "exited" });
    },
    restart: (name) => {
      const { phase } = state.services[name];
      if (phase !== "exited" && phase !== "ready") return;
      report(name, "Restarting service.");
      launch([name]);
    },
    save: (hosts) => {
      const problem = describeHostProblem(hosts);
      if (problem !== undefined) {
        if (problem === state.rejection) return;
        update({ rejection: problem });
        report(STACK_NAME, `configuration reload rejected: ${problem}`, "ERROR");
        return;
      }
      const changed = allServices.filter((name) => hosts[name] !== state.hosts[name]);
      if (changed.length === 0 && state.rejection === undefined) return;
      update({ hosts, rejection: undefined });
      if (allServices.every((name) => state.services[name].phase === "stopped")) return;
      const isAffected = (service: IServiceDefinition): boolean =>
        changed.includes(service.name) || service.dependsOn.some((name) => changed.includes(name));
      launch(
        SERVICES.filter(isAffected).map((service) => service.name),
        () => report(STACK_NAME, "configuration reloaded: devhost.toml"),
      );
    },
    request: (name, line) => {
      const { phase, processId } = state.services[name];
      if (phase === "ready") report(`${name}:${processId}`, line);
    },
  };
}

function createStoppedState(): IStackState {
  const stopped: IServiceState = { phase: "stopped", processId: 0 };
  const hosts: ServiceHosts = { ...INITIAL_HOSTS };
  return { hosts, services: { web: stopped, api: stopped, admin: stopped }, log: [], rejection: undefined };
}

function readDefinition(name: ServiceName): IServiceDefinition {
  const definition = SERVICES.find((service) => service.name === name);
  if (definition === undefined) throw new Error(`The stack has no service ${name}`);
  return definition;
}
