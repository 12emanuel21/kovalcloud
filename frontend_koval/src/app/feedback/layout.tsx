import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Encuesta de satisfacción | KobePOS',
  description: 'Califica tu pedido en segundos.',
};

export default function FeedbackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
