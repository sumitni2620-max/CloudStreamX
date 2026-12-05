import { Footer } from "@/components/footer";
import { Header } from "@/components/Header";
import { WindowsTitlebar } from "@/components/WindowsTitlebar";
import { StartupSplash } from "@/components/StartupSplash";
import { CloudCinemaPlayerModal } from "@/components/CloudCinemaPlayerModal";
import { UpdatePromptModal } from "@/components/UpdatePromptModal";
import { Loading } from "@/components/Loading";
import { Providers } from "@/providers";
import { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import classNames from "classnames";
import "../globals.css";

interface MyRouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  component: () => <Outlet />,
  notFoundComponent: () => <div>Not Found</div>,
  pendingComponent: () => <Loading fullscreen />,
  shellComponent({ children }) {
    return (
      <Providers>
        <div
          className={classNames(
            "font-montserrat text-sm bg-black text-white"
          )}
        >
          <WindowsTitlebar />
          <StartupSplash />
          <div className="pt-10">
            <Header />
            <div className="min-h-screen bg-black/95 text-white">
              <main className="pt-16">{children}</main>
            </div>
            <Footer />
            <CloudCinemaPlayerModal />
            <UpdatePromptModal />
          </div>
        </div>
      </Providers>
    );
  },
  codeSplitGroupings: [
    ["component", "loader", "errorComponent", "notFoundComponent"],
  ],
  errorComponent: ({ error }) => (
    <div>
      Error: {error.message}, <a href="/">Go Home</a>
    </div>
  ),
});
