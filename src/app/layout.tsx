import type { Metadata } from 'next';
import './globals.css';
import { TopBar } from '@/components/TopBar';

export const metadata: Metadata = {
  title: 'UML Generator',
  description: 'Generate PlantUML diagrams from natural language requirements.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <div className="app-shell">
          <TopBar />
          {children}
        </div>
      </body>
    </html>
  );
}
