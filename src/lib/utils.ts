import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getDirectMediaUrl(url: string | undefined, type: 'image' | 'audio' | 'video' | 'unknown' = 'unknown'): string {
  if (!url) return '';
  
  let fileId = '';
  
  // Handle drive.google.com/file/d/ID/view
  const fileMatch = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch && fileMatch[1]) {
    fileId = fileMatch[1];
  } else {
    // Handle drive.google.com/open?id=ID or drive.google.com/uc?id=ID
    const openMatch = url.match(/id=([a-zA-Z0-9_-]+)/);
    if (url.includes('drive.google.com') && openMatch && openMatch[1]) {
      fileId = openMatch[1];
    }
  }

  if (fileId) {
    if (type === 'image') {
      // Use thumbnail endpoint for images as it's more reliable for embedding and bypasses virus scan warnings
      return `https://drive.google.com/thumbnail?id=${fileId}&sz=w1000`;
    }
    // For audio/video, export=download is required to get the raw stream
    return `https://drive.google.com/uc?export=download&id=${fileId}`;
  }
  
  return url;
}


export function getYouTubeEmbedUrl(url: string | undefined): string | null {
  if (!url) return null;
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match && match[1] ? `https://www.youtube.com/embed/${match[1]}` : null;
}


export async function compressImageFile(
  file: File,
  maxWidth = 1280,
  quality = 0.8
): Promise<File> {
  if (
    !file.type.startsWith('image/') ||
    file.type === 'image/gif' ||
    file.type === 'image/svg+xml'
  ) {
    return file;
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, '') || 'pasted_image';
          resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}
