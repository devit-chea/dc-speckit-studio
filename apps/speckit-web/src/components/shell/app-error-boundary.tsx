import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Theme } from "@astryxdesign/core/theme";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { loadColorMode } from "../../api";
import { defaultThemeSlug, themes } from "../../astryx-themes";

const FALLBACK_MAX_WIDTH = 480;

interface AppErrorBoundaryProps {
  children: ReactNode;
  onReload?: () => void;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

function safeColorMode(): "light" | "dark" {
  try {
    return typeof window !== "undefined" ? loadColorMode() : "light";
  } catch {
    return "light";
  }
}

/**
 * Top-level React error boundary so an unexpected render/commit failure shows a
 * themed recovery screen instead of unmounting the root to a blank page.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Unhandled UI error caught by AppErrorBoundary:", error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ error: null });
  };

  private handleReload = (): void => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }
    const detail = this.state.error.message || "An unexpected error occurred while rendering the page.";
    return (
      <Theme theme={themes[defaultThemeSlug]} mode={safeColorMode()}>
        <Center height="100%" padding={6}>
          <Center maxWidth={FALLBACK_MAX_WIDTH} axis="horizontal">
            <EmptyState
              headingLevel={1}
              icon={<Icon icon={AlertTriangle} size="lg" color="error" />}
              title="Something went wrong"
              description={detail}
              actions={
                <HStack gap={2} align="center">
                  <Button label="Try again" variant="secondary" onClick={this.handleReset} />
                  <Button
                    label="Reload page"
                    variant="primary"
                    icon={<Icon icon={RotateCcw} size="xsm" />}
                    onClick={this.handleReload}
                  />
                </HStack>
              }
            />
          </Center>
        </Center>
      </Theme>
    );
  }
}
