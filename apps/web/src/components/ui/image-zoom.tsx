"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useUiPreferences } from "@/lib/ui-preferences";

export function ImageZoom({ src, alt, className, style }: { src: string; alt: string; className?: string; style?: React.CSSProperties }) {
  const { t } = useUiPreferences();
  return (
    <Dialog.Root>
      <Dialog.Trigger aria-label={t("View image: {alt}", { alt })} className="block max-w-full cursor-zoom-in rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--link)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className={className} style={style} />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/80" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-10">
          <Dialog.Title className="sr-only">{alt}</Dialog.Title>
          <Dialog.Close className="absolute inset-0 cursor-zoom-out" aria-label={t("Close image")} tabIndex={-1} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} className="relative max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
          <Dialog.Close aria-label={t("Close")} className="absolute right-4 top-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80">
            <X aria-hidden className="h-5 w-5" />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
