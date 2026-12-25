import "./globals.css";
import { ToastProvider } from "@/components/toast";

export const metadata = {
  title: "FixMate — trusted repairs, at your door",
  description:
    "Book verified technicians for smartphone, laptop, AC and appliance repairs.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
