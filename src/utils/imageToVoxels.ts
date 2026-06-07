export interface VoxelData {
  x: number;
  y: number;
  z: number;
  color: string;
}

export async function processImageToVoxels(dataUrl: string, maxResolution = 32): Promise<VoxelData[]> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "Anonymous";
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error("Could not get 2d context"));
        return;
      }

      let width = img.width;
      let height = img.height;
      if (width > maxResolution || height > maxResolution) {
        if (width > height) {
          height = Math.round((height * maxResolution) / width);
          width = maxResolution;
        } else {
          width = Math.round((width * maxResolution) / height);
          height = maxResolution;
        }
      }

      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(img, 0, 0, width, height);

      const imageData = ctx.getImageData(0, 0, width, height);
      const data = imageData.data;
      const voxels: VoxelData[] = [];

      const offsetX = width / 2;
      const offsetY = height / 2;

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const index = (y * width + x) * 4;
          const r = data[index];
          const g = data[index + 1];
          const b = data[index + 2];
          const a = data[index + 3];

          if (a > 128) { // Only mostly solid pixels
            const color = `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
            
            // Add a 3-voxel thick extrusion
            for (let z = -1; z <= 1; z++) {
              voxels.push({
                x: x - offsetX,
                y: -(y - offsetY),
                z: z,
                color
              });
            }
          }
        }
      }
      resolve(voxels);
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}
