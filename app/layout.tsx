import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OptionLens | Options Strategy Analyser",
  description: "Model options strategy payoff, risk and Greeks from an uploaded option chain.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
