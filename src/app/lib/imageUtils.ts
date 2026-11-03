/**
 * Helper to downscale and compress images to keep local database and cloud payload lightweight.
 */
export const resizeImage = (
  base64Str: string,
  maxWidth = 250,
  maxHeight = 250,
  quality = 0.75,
): Promise<string> => {
  return new Promise((resolve) => {
    if (!base64Str || typeof base64Str !== "string") {
      resolve("");
      return;
    }

    // If string is small enough (< 30KB) and valid data URL, resolve directly
    if (base64Str.length < 30000 && base64Str.startsWith("data:image/")) {
      resolve(base64Str);
      return;
    }

    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = base64Str;
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          let width = img.width || maxWidth;
          let height = img.height || maxHeight;

          if (width > height) {
            if (width > maxWidth) {
              height = Math.round(height * (maxWidth / width));
              width = maxWidth;
            }
          } else {
            if (height > maxHeight) {
              width = Math.round(width * (maxHeight / height));
              height = maxHeight;
            }
          }

          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const compressed = canvas.toDataURL("image/jpeg", quality);
            resolve(compressed);
          } else {
            resolve(base64Str.length > 200000 ? base64Str.slice(0, 200000) : base64Str);
          }
        } catch (canvasErr) {
          console.warn("Error rendering image to canvas:", canvasErr);
          resolve(base64Str.length > 200000 ? base64Str.slice(0, 200000) : base64Str);
        }
      };

      img.onerror = (e) => {
        console.warn("Error loading image element for resize:", e);
        resolve(base64Str.length > 200000 ? base64Str.slice(0, 200000) : base64Str);
      };
    } catch (err) {
      console.warn("Exception in resizeImage:", err);
      resolve(base64Str.length > 200000 ? base64Str.slice(0, 200000) : base64Str);
    }
  });
};
