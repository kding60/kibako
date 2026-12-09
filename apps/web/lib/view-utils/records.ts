import type { RecordSummary } from "@core/domain";
import type { ViewRecord } from "@/components/views/types";

/** Serializable ViewRecord for client islands (Dates → ISO strings). */
export function toViewRecord(r: RecordSummary): ViewRecord {
  return {
    id: r.id,
    packType: r.packType,
    title: r.title,
    status: r.status,
    data: r.data,
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}
