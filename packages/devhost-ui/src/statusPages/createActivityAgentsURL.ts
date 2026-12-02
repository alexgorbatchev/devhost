const AGENTS_PATH = "/__devhost__/agents";

interface IPageLocation {
  search: string;
}

/** The running agents list for the checkout this page was opened for, which its query names. */
export function createActivityAgentsURL(location: IPageLocation): string {
  return `${AGENTS_PATH}${location.search}`;
}
