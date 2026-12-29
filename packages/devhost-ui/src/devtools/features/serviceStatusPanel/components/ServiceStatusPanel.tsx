import { Badge, Button, IconText } from "@alexgorbatchev/shadcn";
import { useContext, useRef, useState, type JSX } from "react";
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ChevronRightIcon,
  FolderGit2Icon,
  LayersIcon,
  RotateCwIcon,
  TriangleAlertIcon,
} from "lucide-react";

import { Icon } from "../../../../components/ui/Icon";

import { cn } from "../../../../lib/utils";

import { InlineNotice } from "../../../shared";
import { MobileToolbarContext } from "../../../shared/mobileToolbarContext";
import { pristineFetch } from "../../../shared/pristineFetch";
import { restartServices } from "../../../shared/restartServices";
import { readRestartTargetServiceName, selectRestartTarget } from "../../../shared/selectRestartTarget";
import { ToolbarPopover } from "../../../shared/components/ToolbarPopover";
import { RestartStackButton } from "../../../shared/components/RestartStackButton";
import { DEFAULT_RESTART_SERVICES_SHORTCUT } from "../../../shared/constants";
import { formatShortcutLabel } from "../../../shared/formatShortcutLabel";
import { readInjectedDevtoolsConfig } from "../../../shared/readInjectedDevtoolsConfig";
import type { ServiceHealth, IStoppedService, IWorktreeRepository } from "../../../shared/types";

import { StoppedServices } from "./StoppedServices";

interface IServiceStatusPanelProps {
  errorMessage: string | null;
  onSetErrorMessage?: (message: string | null) => void;
  /** The service routed to this page, which the restart command targets when no service changed. */
  pageServiceName?: string | null;
  services: ServiceHealth[];
  stoppedServices?: IStoppedService[];
  repositories?: IWorktreeRepository[];
  onStartServices?: (serviceNames: string[]) => Promise<string | null>;
}

type ServiceDotState = "down" | "dirty" | "ok" | "restarting";

const serviceDotClassNames: Record<ServiceDotState, string> = {
  dirty: "bg-warning",
  down: "bg-destructive ring-2 ring-destructive/25",
  ok: "bg-success",
  restarting: "animate-spin border-2 border-warning border-r-transparent",
};

const serviceStateLabels: Record<ServiceDotState, string> = {
  dirty: "up, files changed",
  down: "down",
  ok: "up",
  restarting: "restarting",
};

const serviceNameCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

export function ServiceStatusPanel(props: IServiceStatusPanelProps): JSX.Element | null {
  const isMobile = useContext(MobileToolbarContext);
  const { restartServicesShortcut, primaryService } = readInjectedDevtoolsConfig();
  const restartTarget = selectRestartTarget(props.services, props.pageServiceName ?? null, primaryService);
  const [isStackRestarting, setIsStackRestarting] = useState<boolean>(false);
  const [isChangedRestarting, setIsChangedRestarting] = useState<boolean>(false);
  const [restartError, setRestartError] = useState<string | null>(null);
  const isRestartPending = isStackRestarting || isChangedRestarting;
  const [isChoosingStoppedService, setIsChoosingStoppedService] = useState<boolean>(false);
  const stoppedServicesButton = useRef<HTMLButtonElement | null>(null);
  const repositories = props.repositories ?? [];
  const stoppedServices = props.stoppedServices ?? [];
  const onStartServices = props.onStartServices;
  // The view closes by itself once its last service has started.
  const isShowingStoppedServices: boolean =
    isChoosingStoppedService && stoppedServices.length > 0 && onStartServices !== undefined;
  const isShowingServices: boolean = !isShowingStoppedServices;
  const onBack = (): void => {
    setIsChoosingStoppedService(false);
    requestAnimationFrame(() => {
      stoppedServicesButton.current?.focus();
    });
  };
  const errorMessage = props.errorMessage ?? restartError;
  const hasError: boolean = errorMessage !== null;

  if (!hasError && props.services.length === 0 && stoppedServices.length === 0) {
    return null;
  }

  const upCount: number = props.services.filter((service: ServiceHealth): boolean => service.status).length;
  const changedCount: number = props.services.filter((service: ServiceHealth): boolean => {
    return service.dirty === true && service.restarting !== true;
  }).length;
  const onSetErrorMessage = props.onSetErrorMessage;
  const changedServiceNames = props.services
    .filter((service) => service.dirty && service.managed)
    .map((service) => service.name);
  const isRestartBlocked =
    isRestartPending ||
    props.services.some((service) => service.restarting === true) ||
    repositories.some((repository) => repository.switching);
  const handleRestartChanged = async (): Promise<void> => {
    if (isRestartBlocked || changedServiceNames.length === 0) return;
    setIsChangedRestarting(true);
    setRestartError(null);
    const message = await restartServices(changedServiceNames, pristineFetch);
    setRestartError(message);
    onSetErrorMessage?.(message);
    setIsChangedRestarting(false);
  };

  const hasManagedServices: boolean = props.services.some((service) => service.managed);
  const ungroupedServices: ServiceHealth[] = props.services.filter(
    (service) => !repositories.some((repository) => repository.serviceNames.includes(service.name)),
  );

  return (
    <span className="flex max-w-full items-center" data-testid="ServiceStatusPanel">
      <ToolbarPopover
        footer={
          isShowingServices && hasManagedServices ? (
            <RestartStackButton
              isDisabled={
                isChangedRestarting ||
                props.services.some((service) => service.restarting === true) ||
                repositories.some((repository) => repository.switching)
              }
              onPendingChange={setIsStackRestarting}
              onRestartChanged={() => restartServices(restartTarget?.serviceNames ?? [], pristineFetch)}
              isRestartChangedDisabled={restartTarget === null}
              restartServiceName={readRestartTargetServiceName(restartTarget)}
              restartChangedShortcut={formatShortcutLabel(restartServicesShortcut ?? DEFAULT_RESTART_SERVICES_SHORTCUT)}
            />
          ) : undefined
        }
        headerStartEnhancer={
          isShowingServices ? undefined : (
            <Button aria-label="Back to services" variant="ghost" onClick={onBack} size="icon">
              <Icon glyph={ArrowLeftIcon} />
            </Button>
          )
        }
        headerEndEnhancer={
          isShowingServices && stoppedServices.length > 0 ? (
            <Button
              variant="secondary"
              ref={stoppedServicesButton}
              disabled={onStartServices === undefined}
              onClick={(): void => {
                setIsChoosingStoppedService(true);
              }}
            >
              <IconText
                endEnhancer={<Icon glyph={ChevronRightIcon} size="sm" />}
                gap="sm"
              >{`Stopped services (${stoppedServices.length})`}</IconText>
            </Button>
          ) : undefined
        }
        notice={
          errorMessage !== null ? (
            <InlineNotice
              testId="ServiceStatusPanel--error"
              tone="danger"
              onDismiss={
                restartError === null && onSetErrorMessage === undefined
                  ? undefined
                  : () => {
                      setRestartError(null);
                      onSetErrorMessage?.(null);
                    }
              }
            >
              {errorMessage}
            </InlineNotice>
          ) : undefined
        }
        panelLabel={isShowingStoppedServices ? "Stopped services" : "Services"}
        panelWidth="lg"
        testId="ServiceStatusPanel--popover"
        triggerContent={
          <>
            {hasError ? <Icon glyph={TriangleAlertIcon} tone="destructive" /> : null}
            {isMobile ? <span className="mr-auto">Services</span> : null}
            <span aria-hidden="true" className="flex gap-[3px]">
              {props.services.map((service: ServiceHealth) => (
                <ServiceStatusDot key={service.name} service={service} />
              ))}
            </span>
            <span aria-hidden="true">{`${upCount}/${props.services.length}`}</span>
            {changedCount > 0 && !hasError ? (
              <Badge aria-hidden="true" variant="warning">{`${changedCount} changed`}</Badge>
            ) : null}
            {isMobile ? <Icon glyph={ChevronRightIcon} /> : null}
          </>
        }
        triggerLabel={readServicesTriggerLabel(upCount, props.services.length, changedCount, hasError)}
        triggerTone={hasError ? "alert" : "default"}
      >
        {isShowingStoppedServices && onStartServices !== undefined ? (
          <StoppedServices
            services={stoppedServices}
            isBlocked={
              isRestartPending ||
              props.services.some((service) => service.restarting === true) ||
              repositories.some((repository) => repository.switching)
            }
            onStart={onStartServices}
          />
        ) : repositories.length > 0 ? (
          <div className="flex flex-col gap-2.5 p-2.5">
            {repositories.map((repository) => {
              const repoServices = props.services.filter((service) => repository.serviceNames.includes(service.name));
              const repoUpCount = repoServices.filter((service) => service.status).length;
              const hasDownServices = repoUpCount < repoServices.length;

              return (
                <section
                  key={repository.id}
                  aria-label={`${repository.name} repository`}
                  className="overflow-hidden rounded-md border border-border bg-card"
                >
                  <header
                    className={cn(
                      "flex items-center gap-1.5 bg-secondary px-2.5 py-1.5",
                      repoServices.length > 0 && "border-b border-border",
                    )}
                  >
                    <Icon glyph={FolderGit2Icon} size="sm" tone="muted" />
                    <strong className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                      {repository.name}
                    </strong>
                    {repository.switching ? (
                      <Badge variant="warning">switching</Badge>
                    ) : repository.error !== undefined ? (
                      <Badge variant="destructive">stopped</Badge>
                    ) : repoServices.length > 0 ? (
                      <span
                        className={cn(
                          "shrink-0 text-xs tabular-nums",
                          hasDownServices ? "font-semibold text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {`${repoUpCount}/${repoServices.length}`}
                      </span>
                    ) : null}
                  </header>
                  <ServiceLists
                    services={repoServices}
                    onSetErrorMessage={onSetErrorMessage}
                    isBlocked={isRestartPending || repository.switching || repository.error !== undefined}
                  />
                </section>
              );
            })}
            {ungroupedServices.length > 0 ? (
              <ServiceGroupSection
                ariaLabel="Other services"
                services={ungroupedServices}
                title="Other"
                onSetErrorMessage={onSetErrorMessage}
                isBlocked={isRestartPending}
              />
            ) : null}
          </div>
        ) : (
          <ServiceLists services={props.services} onSetErrorMessage={onSetErrorMessage} isBlocked={isRestartPending} />
        )}
      </ToolbarPopover>
      {changedCount > 0 && !hasError ? (
        <Button
          aria-label="Restart changed services"
          title="Restart changed services"
          variant={isMobile ? "outline" : "ghost"}
          disabled={isRestartBlocked || changedServiceNames.length === 0}
          onClick={() => {
            void handleRestartChanged();
          }}
          size={isMobile ? "sm" : "icon"}
        >
          {isMobile ? (
            <span className="flex text-warning">
              <IconText startEnhancer={<Icon glyph={RotateCwIcon} isSpinning={isChangedRestarting} />} gap="xs">
                {changedCount}
              </IconText>
            </span>
          ) : (
            <Icon glyph={RotateCwIcon} isSpinning={isChangedRestarting} />
          )}
        </Button>
      ) : null}
    </span>
  );
}

interface IServiceGroupSectionProps extends IServiceRowsProps {
  ariaLabel: string;
  title: string;
}

function ServiceGroupSection({
  ariaLabel,
  isBlocked,
  onSetErrorMessage,
  services,
  title,
}: IServiceGroupSectionProps): JSX.Element {
  const upCount = services.filter((service) => service.status).length;
  const hasDownServices = upCount < services.length;

  return (
    <section aria-label={ariaLabel} className="overflow-hidden rounded-md border border-border bg-card">
      <header className="flex items-center gap-1.5 border-b border-border bg-secondary px-2.5 py-1.5">
        <Icon glyph={LayersIcon} size="sm" tone="muted" />
        <strong className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{title}</strong>
        <span
          className={cn(
            "shrink-0 text-xs tabular-nums",
            hasDownServices ? "font-semibold text-destructive" : "text-muted-foreground",
          )}
        >
          {`${upCount}/${services.length}`}
        </span>
      </header>
      <ServiceLists services={services} onSetErrorMessage={onSetErrorMessage} isBlocked={isBlocked} />
    </section>
  );
}

interface IServiceRowsProps {
  services: ServiceHealth[];
  onSetErrorMessage?: (message: string | null) => void;
  isBlocked: boolean;
}
function ServiceLists(props: IServiceRowsProps): JSX.Element | null {
  const sortedServices = props.services.toSorted((first, second) =>
    serviceNameCollator.compare(first.name, second.name),
  );
  const groups = [
    { label: "Applications", services: sortedServices.filter((service) => service.url !== undefined) },
    { label: "Services", services: sortedServices.filter((service) => service.url === undefined) },
  ].filter((group) => group.services.length > 0);

  if (groups.length === 0) {
    return null;
  }

  const showGroupHeadings = groups.length > 1;

  return (
    <div className="py-1">
      {groups.map((group) => (
        <div
          key={group.label}
          className={cn(
            showGroupHeadings && "not-first:mt-1 not-first:border-t not-first:border-border not-first:pt-1",
          )}
        >
          {showGroupHeadings ? (
            <h3 className="m-0 px-2.5 pt-1 pb-0.5 text-xs font-medium tracking-wider text-muted-foreground uppercase">
              {group.label}
            </h3>
          ) : null}
          <ServiceRows {...props} services={group.services} label={group.label} />
        </div>
      ))}
    </div>
  );
}

interface ILabeledServiceRowsProps extends IServiceRowsProps {
  label: string;
}

function ServiceRows({ services, onSetErrorMessage, isBlocked, label }: ILabeledServiceRowsProps): JSX.Element {
  return (
    <ul aria-label={label} className="m-0 list-none p-0" data-testid="ServiceRows">
      {services.map((service: ServiceHealth) => {
        const dotState: ServiceDotState = readServiceDotState(service);
        const isChanged: boolean = dotState === "dirty";

        return (
          <li
            key={service.name}
            className="flex min-h-7 items-center gap-2 px-2.5 py-1 hover:bg-secondary"
            data-testid="ServiceRows--service"
          >
            <ServiceStatusDot service={service} />
            <span className="sr-only">{serviceStateLabels[dotState]}</span>
            <span className="flex min-w-0 flex-1 items-center">
              {service.url === undefined ? (
                <span className={cn("min-w-0 truncate", !service.status && "font-semibold text-destructive")}>
                  {service.name}
                </span>
              ) : (
                <a
                  className={cn(
                    "relative touch-target inline-flex max-w-full min-w-0 items-center gap-1 underline decoration-faint underline-offset-2 hover:text-primary hover:decoration-primary",
                    service.status ? "text-foreground" : "font-semibold text-destructive",
                  )}
                  href={service.url}
                  rel="noopener noreferrer"
                  target="_blank"
                  title={`Open ${service.name} in a new window`}
                >
                  <span className="min-w-0 truncate">{service.name}</span>
                  <Icon glyph={ArrowUpRightIcon} size="sm" tone="muted" />
                </a>
              )}
            </span>
            {service.managed ? null : (
              <Badge variant="secondary" title="Not managed by devhost; cannot restart">
                external
              </Badge>
            )}
            {isChanged ? <Badge variant="warning">changed</Badge> : null}
            {service.managed ? (
              <Button
                aria-label={`Restart ${service.name}`}
                disabled={service.restarting === true || isBlocked}
                title={service.restarting === true ? "Restarting…" : `Restart ${service.name}`}
                variant={isChanged ? "warning" : !service.status ? "destructive" : "ghost"}
                onClick={(): void => {
                  void restartServices([service.name], pristineFetch).then((message) => onSetErrorMessage?.(message));
                }}
                size="icon"
              >
                <Icon glyph={RotateCwIcon} isSpinning={service.restarting === true} />
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

interface IServiceStatusDotProps {
  service: ServiceHealth;
}

function ServiceStatusDot(props: IServiceStatusDotProps): JSX.Element {
  const dotState: ServiceDotState = readServiceDotState(props.service);

  return (
    <span
      aria-hidden="true"
      className={cn("size-2 shrink-0 rounded-full", serviceDotClassNames[dotState])}
      data-state={dotState}
      title={`${props.service.name}: ${serviceStateLabels[dotState]}`}
    />
  );
}

function readServiceDotState(service: ServiceHealth): ServiceDotState {
  if (service.restarting === true) {
    return "restarting";
  }

  if (!service.status) {
    return "down";
  }

  return service.dirty === true ? "dirty" : "ok";
}

function readServicesTriggerLabel(
  upCount: number,
  totalCount: number,
  changedCount: number,
  hasError: boolean,
): string {
  const summary: string = `Services: ${upCount} of ${totalCount} up`;
  const changedSuffix: string = changedCount > 0 ? `, ${changedCount} changed` : "";
  const errorSuffix: string = hasError ? ", error" : "";

  return `${summary}${changedSuffix}${errorSuffix}`;
}
