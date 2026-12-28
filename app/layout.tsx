import "./style.css";
export const metadata = { title: "E-Akte Bund" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
