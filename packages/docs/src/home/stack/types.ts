export type ServiceName = "web" | "api" | "admin";

export type ServicePhase = "stopped" | "starting" | "ready" | "exited";

export type LogLevel = "INFO" | "ERROR";

export type ServiceHosts = Record<ServiceName, string>;

export interface IServiceDefinition {
  name: ServiceName;
  port: number;
  dependsOn: readonly ServiceName[];
  crashMessage: string;
}

export interface IServiceState {
  phase: ServicePhase;
  processId: number;
}

export interface ILogLine {
  id: number;
  // Absent for a command the visitor ran, which has a prompt in place of a tag and a level.
  source?: string;
  level?: LogLevel;
  text: string;
}

export interface IStackState {
  hosts: ServiceHosts;
  services: Record<ServiceName, IServiceState>;
  log: readonly ILogLine[];
  // Why the last save was refused. The stack keeps running with the hosts it accepted before.
  rejection: string | undefined;
}

export interface IStackPageView {
  kind: "app" | "starting" | "exited" | "stopped";
  // The service the page is about, which differs from the open one when a service it depends on exited.
  service: ServiceName;
}

export type CancelTimer = () => void;

export type LaunchReport = () => void;

export interface IStackSimulationOptions {
  schedule: (callback: () => void, delay: number) => CancelTimer;
  onChange: (state: IStackState) => void;
}

export interface IStackSimulation {
  start: () => void;
  stop: () => void;
  crash: (service: ServiceName) => void;
  restart: (service: ServiceName) => void;
  save: (hosts: ServiceHosts) => void;
  request: (service: ServiceName, line: string) => void;
}
