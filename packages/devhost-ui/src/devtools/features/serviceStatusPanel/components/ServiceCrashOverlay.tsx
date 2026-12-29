import { Button, IconText } from "@alexgorbatchev/shadcn";
import { RotateCwIcon } from "lucide-react";

import { Icon } from "../../../../components/ui/Icon";
import { useEffect, useId, useRef, useState, type JSX } from "react";

import { InlineNotice } from "../../../shared";
import { STATUS_PAGE_ATTRIBUTE_NAME } from "../../../shared/constants";
import { pristineFetch } from "../../../shared/pristineFetch";
import { restartServices } from "../../../shared/restartServices";
import { RestartStackButton } from "../../../shared/components/RestartStackButton";
import type { ServiceHealth, ServiceLogEntry } from "../../../shared/types";
import { reloadPage } from "../../../shared/reloadPage";
import { ServiceCrashLog } from "./ServiceCrashLog";

interface IServiceCrashOverlayProps {
  services: ServiceHealth[];
  entries: ServiceLogEntry[];
}

export function ServiceCrashOverlay({ services, entries }: IServiceCrashOverlayProps): JSX.Element {
  const dialogReference = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [pendingServices, setPendingServices] = useState<string[]>([]);
  const [isStackRestarting, setIsStackRestarting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogReference.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const handleRestart = async (serviceName: string): Promise<void> => {
    setPendingServices((current) => [...current, serviceName]);
    setErrorMessage(null);
    const error = await restartServices([serviceName], pristineFetch);
    setErrorMessage(error);
    setPendingServices((current) => current.filter((name) => name !== serviceName));
    if (error === null && document.body.hasAttribute(STATUS_PAGE_ATTRIBUTE_NAME)) {
      reloadPage();
    }
  };

  return (
    <dialog
      ref={dialogReference}
      aria-labelledby={titleId}
      className="pointer-events-auto fixed inset-0 m-0 flex h-dvh max-h-none w-screen max-w-none flex-col gap-3 overflow-auto border-0 bg-background p-4 font-mono text-[max(13px,var(--ag-control-text))] text-foreground"
      data-testid="ServiceCrashOverlay"
      onCancel={(event) => event.preventDefault()}
    >
      <header className="flex flex-col gap-1">
        <h1 id={titleId} className="m-0 font-semibold text-destructive">
          Service exited
        </h1>
        <p className="m-0 text-muted-foreground">devhost is running. Review the service logs and restart when ready.</p>
      </header>
      {errorMessage !== null ? <InlineNotice tone="danger">{errorMessage}</InlineNotice> : null}
      {services.map((service) => {
        const isRestarting = service.restarting === true || pendingServices.includes(service.name);
        const serviceEntries = entries.filter((entry) => entry.serviceName === service.name);
        return (
          <section
            key={service.name}
            aria-label={`${service.name} recovery`}
            className="flex min-h-40 flex-1 flex-col gap-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 font-semibold">
                {service.name} <span className="text-muted-foreground">(exit code {service.exitCode})</span>
              </h2>
              <Button
                disabled={isRestarting || isStackRestarting}
                variant="default"
                onClick={() => {
                  void handleRestart(service.name);
                }}
              >
                <IconText startEnhancer={<Icon glyph={RotateCwIcon} />} gap="sm">
                  {isRestarting ? `Restarting ${service.name}…` : `Restart ${service.name}`}
                </IconText>
              </Button>
            </div>
            <ServiceCrashLog serviceName={service.name} entries={serviceEntries} />
          </section>
        );
      })}
      <RestartStackButton
        isFlush
        isDisabled={pendingServices.length > 0 || services.some((service) => service.restarting === true)}
        onPendingChange={setIsStackRestarting}
      />
    </dialog>
  );
}
