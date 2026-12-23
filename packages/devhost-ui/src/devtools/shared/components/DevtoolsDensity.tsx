import { DensityProvider } from "@alexgorbatchev/shadcn";
import type { JSX, PropsWithChildren } from "react";

/**
 * The density of the devtools: compact, and the library's touch sizes on a phone or a coarse pointer. Each devtools
 * top layer renders its own, because the density tokens reach only the DOM below the provider.
 */
export function DevtoolsDensity({ children }: PropsWithChildren): JSX.Element {
  return (
    <DensityProvider
      density="compact"
      touchOnMobile
      render={<div className="contents" />}
      data-testid="DevtoolsDensity"
    >
      {children}
    </DensityProvider>
  );
}
