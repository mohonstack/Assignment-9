import "./globals.css";

export const metadata = {
  title: "FixMate — trusted repairs, at your door",
  description:
    "Book verified technicians for smartphone, laptop, AC and appliance repairs.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
