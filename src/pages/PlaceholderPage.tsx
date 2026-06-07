import { OwnerLayout } from '../components/OwnerLayout';

export function PlaceholderPage({ title }: { title: string }) {
  return (
    <OwnerLayout>
      <div className="rounded-2xl border border-gray-800 bg-gray-900 p-6 md:p-8">
        <div className="text-sm font-semibold tracking-wide text-gray-400">
          Page
        </div>
        <div className="mt-2 text-2xl md:text-3xl font-semibold text-white">
          {title}
        </div>
      </div>
    </OwnerLayout>
  );
}
