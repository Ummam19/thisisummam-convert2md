import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import appCss from "../styles.css?url";
import { useEffect } from "react";

function ClickSound() {
  useEffect(() => {
    const audio = new Audio(`${import.meta.env.BASE_URL}click.mp3`);
    audio.preload = "auto";

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const button = target.closest(
        'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]'
      );

      if (!button) return;
      if (button.matches(":disabled") || button.getAttribute("aria-disabled") === "true") return;

      const sound = audio.cloneNode(true) as HTMLAudioElement;
      sound.volume = audio.volume;
      sound.play().catch(() => {});
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  return null;
}

const APP_NAME = "thisisummam";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "thisisummam" },
      {
        name: "description",
        content: "Ubah PDF, Word, slide, spreadsheet, data, dan email menjadi Markdown.",
      },
      { name: "theme-color", content: "#000000" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/convert2md/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/convert2md/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/convert2md/__grok/icon-180.png" },
    ],
  }),
  component: () => (
    <html lang="id" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('lumina-theme')==='light')document.documentElement.classList.add('light')}catch(e){}",
          }}
        />
        <HeadContent />
      </head>
      <body>
        <ClickSound />
        <PreviewHostBridge />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  ),
});
