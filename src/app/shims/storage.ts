/** Firebase Storage-compatible helpers backed by Lovable Cloud file storage (private "avatars" bucket). */
import { supabase } from "@/integrations/supabase/client";
import { getAuth } from "./auth";
import { withNetworkTimeout } from "../lib/networkTimeout";

const BUCKET = "avatars";
const TEN_YEARS = 60 * 60 * 24 * 365 * 10;

export function getStorage(..._a: any[]) {
  return { type: "storage" };
}

export interface StorageReference {
  fullPath: string;
  name: string;
}

export function ref(_s: any, path: string): StorageReference {
  return { fullPath: path, name: path.split("/").pop() || path };
}

function objectPath(r: StorageReference) {
  const uid = getAuth().currentUser?.uid ?? "anon";
  return `${uid}/${r.fullPath.replace(/^\/+/, "")}`;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] || "application/octet-stream";
  const bin = atob(body);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export async function uploadString(r: StorageReference, value: string, format: string = "raw") {
  const blob =
    format === "data_url"
      ? dataUrlToBlob(value)
      : format === "base64"
        ? dataUrlToBlob(`data:application/octet-stream;base64,${value}`)
        : new Blob([value], { type: "text/plain" });
  const { error } = await withNetworkTimeout(supabase.storage
    .from(BUCKET)
    .upload(objectPath(r), blob, { upsert: true, contentType: blob.type }));
  if (error) throw Object.assign(new Error(error.message), { code: "storage/unknown" });
  return { ref: r, metadata: { fullPath: r.fullPath } };
}

export async function uploadBytes(r: StorageReference, data: Blob | Uint8Array | ArrayBuffer) {
  const blob = data instanceof Blob ? data : new Blob([data as any]);
  const { error } = await withNetworkTimeout(supabase.storage
    .from(BUCKET)
    .upload(objectPath(r), blob, { upsert: true }));
  if (error) throw Object.assign(new Error(error.message), { code: "storage/unknown" });
  return { ref: r, metadata: { fullPath: r.fullPath } };
}

export async function getDownloadURL(r: StorageReference) {
  const { data, error } = await withNetworkTimeout(supabase.storage
    .from(BUCKET)
    .createSignedUrl(objectPath(r), TEN_YEARS));
  if (error || !data)
    throw Object.assign(new Error(error?.message || "not found"), {
      code: "storage/object-not-found",
    });
  return data.signedUrl;
}

export async function deleteObject(r: StorageReference) {
  const { error } = await withNetworkTimeout(supabase.storage.from(BUCKET).remove([objectPath(r)]));
  if (error) throw error;
}
