export const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_ORIGIN?.replace(/\/$/, "") ?? "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_ORIGIN}${path}`, {
    ...init,
    credentials: "include",
    headers: init?.body instanceof FormData ? init?.headers : { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    let message = `请求失败 (${response.status})`;
    try {
      const payload = await response.json();
      if (typeof payload?.detail === "string") message = payload.detail;
    } catch {
      /* 保持默认消息 */
    }
    throw new ApiError(response.status, message);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export type User = { id: string; email: string; display_name: string | null };

export type Summary = {
  trip_id: string;
  title: string;
  status: string;
  timezone: string | null;
  assets: number;
  images: number;
  videos: number;
  duplicate_groups: number;
  similar_groups: number;
  no_time: number;
  no_gps: number;
  processing: number;
  failed: number;
  days: number;
  start_date: string | null;
  end_date: string | null;
};

export type Trip = {
  id: string;
  title: string;
  status: string;
  timezone: string | null;
  created_at: string;
  summary: Summary;
};

export type Asset = {
  id: string;
  file_name: string;
  file_type: "image" | "video";
  file_size: number;
  status: string;
  captured_at: string | null;
  captured_local: string | null;
  time_source: string;
  time_confidence: number;
  has_gps: boolean;
  width: number | null;
  height: number | null;
  quality_score: number | null;
  is_primary: boolean;
  similar_group_size: number;
  thumb_url: string | null;
  original_available: boolean;
  error: string | null;
};

export const api = {
  me: () => request<User>("/api/auth/me"),
  login: (email: string, password: string) =>
    request<User>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  register: (email: string, password: string) =>
    request<User>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),
  trips: () => request<Trip[]>("/api/trips"),
  trip: (id: string) => request<Trip>(`/api/trips/${id}`),
  createTrip: (title: string, timezone?: string) =>
    request<Trip>("/api/trips", { method: "POST", body: JSON.stringify({ title, timezone }) }),
  assets: (tripId: string) =>
    request<{ total: number; items: Asset[]; summary: Summary }>(`/api/trips/${tripId}/assets`),
  generate: (tripId: string) =>
    request<{ document_id: string; page_count: number }>(`/api/trips/${tripId}/generate`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  magazine: (docId: string) => request<Magazine>(`/api/magazines/${docId}`),
};

export type Copy = { text: string; fact_level: string };

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; text: Copy }
  | { type: "kicker"; text: Copy }
  | { type: "paragraph"; text: Copy }
  | { type: "lede"; text: Copy }
  | { type: "photo"; assetId: string; slot: "hero" | "full" | "half" | "third"; caption?: Copy }
  | { type: "photoGrid"; assetIds: string[]; layout: string }
  | { type: "facts"; items: { label: string; value: string }[] }
  | { type: "list"; items: { label: string; text: string }[] }
  | { type: "route"; items: { day: string; time: string; label: string; detail: string }[] }
  | { type: "divider" };

export type MagazinePage = {
  index: number;
  page_type: string;
  blocks: Block[];
  event_ids: string[] | null;
};

export type Magazine = {
  id: string;
  trip_id: string;
  template_id: string;
  status: string;
  page_count: number;
  pages: MagazinePage[];
  images: Record<string, { url: string; width: number | null; height: number | null }>;
};

export function thumbUrl(asset: Asset): string | null {
  return asset.thumb_url ? `${API_ORIGIN}${asset.thumb_url}` : null;
}

/** 用 XHR 上传，因为有真实的上传进度（fetch 目前拿不到）。 */
export function uploadAsset(
  tripId: string,
  file: File,
  onProgress: (ratio: number) => void,
): Promise<Asset> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_ORIGIN}/api/trips/${tripId}/assets`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText) as Asset);
      } else {
        let message = `上传失败 (${xhr.status})`;
        try {
          const payload = JSON.parse(xhr.responseText);
          if (typeof payload?.detail === "string") message = payload.detail;
        } catch {
          /* ignore */
        }
        reject(new ApiError(xhr.status, message));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "网络错误，请检查后端是否在 8000 端口运行"));
    xhr.send(form);
  });
}

export const ACCEPTED = ".jpg,.jpeg,.png,.webp,.heic,.heif,.mp4,.mov";
