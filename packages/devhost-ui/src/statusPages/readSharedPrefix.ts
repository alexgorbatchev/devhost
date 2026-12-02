/**
 * The words every label starts with, such as the project name a harness puts before each session name, up to the
 * last separator. One label has none to drop.
 */
export function readSharedPrefix(labels: readonly string[]): string {
  const [first, ...rest] = labels;
  if (first === undefined || rest.length === 0) return "";
  let length = 0;
  while (length < first.length && rest.every((label) => label[length] === first[length])) length += 1;
  const shared = first.slice(0, length);
  const boundary = Math.max(shared.lastIndexOf(": "), shared.lastIndexOf(" · "));
  if (boundary === -1) return "";
  const prefix = first.slice(0, shared.lastIndexOf(": ") === boundary ? boundary + 2 : boundary + 3);
  return labels.every((label) => label.length > prefix.length) ? prefix : "";
}
