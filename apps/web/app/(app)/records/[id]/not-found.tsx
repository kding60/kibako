import { RecordNotFoundMessage } from "@/components/app/record-not-found";

/** Segment not-found boundary (any other `notFound()` under /records/[id]). */
export default function RecordNotFound() {
  return <RecordNotFoundMessage />;
}
