"use client";

import { NextIntlClientProvider, useLocale, useMessages, useTimeZone } from "next-intl";
import type { ReactNode } from "react";
import { reportIntlError } from "./report";

/**
 * Gives everything below it the same messages, language and time zone, plus `onError`: a missing or broken message
 * goes to Sentry once (the root layout's provider is a server component and cannot hold a function). The fallback
 * text stays.
 */
export function IntlReporter({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const messages = useMessages();
  const timeZone = useTimeZone();
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone={timeZone} onError={reportIntlError}>
      {children}
    </NextIntlClientProvider>
  );
}
