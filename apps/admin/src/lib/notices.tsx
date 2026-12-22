import { Feedback } from "@gym/ui";

/** ?notice= / ?error= from a redirecting server action. */
export function Notices({
  sp,
}: {
  sp: Record<string, string | string[] | undefined>;
}) {
  return (
    <>
      {typeof sp.notice === "string" && (
        <Feedback tone="success" className="mb-4">
          {sp.notice}
        </Feedback>
      )}
      {typeof sp.error === "string" && (
        <Feedback tone="danger" className="mb-4">
          {sp.error}
        </Feedback>
      )}
    </>
  );
}
