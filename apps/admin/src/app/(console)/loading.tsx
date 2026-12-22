import { Skeleton } from "@gym/ui";

export default function Loading() {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading page...</span>
      <Skeleton className="h-8 w-48 max-w-full" />
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
