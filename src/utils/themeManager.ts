import { ThemeData } from '../types';

export const generateThemeChipHtml = (theme: ThemeData): string => {
  const jsonString = JSON.stringify(theme, null, 2);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>L.U.N.E.S Theme Chip: ${theme.name}</title>
  <style>
    body { 
      background: #000; 
      color: #fff; 
      font-family: 'Courier New', Courier, monospace; 
      display: flex; 
      flex-direction: column; 
      align-items: center; 
      justify-content: center; 
      height: 100vh; 
      margin: 0; 
      overflow: hidden;
    }
    .chip-container {
      perspective: 1000px;
    }
    .chip { 
      width: 240px; 
      height: 360px; 
      border: 3px solid ${theme.themeColor}; 
      border-radius: 20px; 
      padding: 20px; 
      background: ${theme.colorNavy}; 
      box-shadow: 0 0 30px ${theme.themeColor}80, inset 0 0 20px ${theme.themeColor}40; 
      position: relative; 
      overflow: hidden; 
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      transform-style: preserve-3d;
      animation: float 4s ease-in-out infinite;
    }
    .chip::before { 
      content: ''; 
      position: absolute; 
      top: 0; 
      left: 0; 
      right: 0; 
      height: 40px; 
      background: repeating-linear-gradient(90deg, transparent, transparent 10px, ${theme.themeColor} 10px, ${theme.themeColor} 20px); 
      opacity: 0.5; 
    }
    .chip::after {
      content: '';
      position: absolute;
      bottom: 20px;
      width: 60px;
      height: 60px;
      border: 4px solid ${theme.themeColor};
      border-radius: 50%;
      opacity: 0.3;
    }
    h1 { 
      margin-top: 20px; 
      text-align: center; 
      font-size: 24px; 
      color: ${theme.themeColor}; 
      text-transform: uppercase; 
      letter-spacing: 4px; 
      text-shadow: 0 0 10px ${theme.themeColor};
    }
    p { 
      text-align: center; 
      font-size: 12px; 
      color: ${theme.appleTextMuted};
      letter-spacing: 2px;
      text-transform: uppercase;
      margin-top: 10px;
    }
    .barcode {
      margin-top: auto;
      margin-bottom: 80px;
      width: 80%;
      height: 30px;
      background: repeating-linear-gradient(90deg, ${theme.appleText} 0, ${theme.appleText} 2px, transparent 2px, transparent 6px, ${theme.appleText} 6px, ${theme.appleText} 10px, transparent 10px, transparent 12px);
      opacity: 0.5;
    }
    @keyframes float {
      0% { transform: translateY(0px) rotateX(5deg) rotateY(-5deg); }
      50% { transform: translateY(-15px) rotateX(-5deg) rotateY(5deg); }
      100% { transform: translateY(0px) rotateX(5deg) rotateY(-5deg); }
    }
  </style>
</head>
<body>
  <div class="chip-container">
    <div class="chip">
      <h1>${theme.name}</h1>
      <p>Neural Interface<br/>Personality Chip</p>
      <div class="barcode"></div>
    </div>
  </div>
  <p style="margin-top: 40px; opacity: 0.5;">Insert into L.U.N.E.S to apply</p>
  <script id="lunes-theme-data" type="application/json">
${jsonString}
  </script>
</body>
</html>`;
};

export const parseThemeChipHtml = (htmlString: string): ThemeData | null => {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlString, 'text/html');
    const scriptTag = doc.getElementById('lunes-theme-data');
    if (scriptTag && scriptTag.textContent) {
      const data = JSON.parse(scriptTag.textContent) as ThemeData;
      if (data.name && data.themeColor) {
        return data;
      }
    }
    return null;
  } catch (error) {
    console.error("Error parsing theme chip:", error);
    return null;
  }
};

export const downloadThemeChip = (theme: ThemeData) => {
  const html = generateThemeChipHtml(theme);
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `lunes-chip-${theme.name.toLowerCase().replace(/\\s+/g, '-')}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const PRESET_THEMES: Record<string, ThemeData> = {
  macOSMonterey: {
    name: "macOS Monterey",
    themeColor: "#0A84FF",
    colorNavy: "#F5F5F7",
    colorDarkBlue: "#E5E5EA",
    colorMedBlue: "#D1D1D6",
    colorLightBlue: "#8E8E93",
    colorOffWhite: "#1C1C1E",
    appleText: "#1C1C1E",
    appleTextMuted: "#8E8E93",
    appleGlassBorder: "rgba(0, 0, 0, 0.1)",
    appleGlass: "rgba(255, 255, 255, 0.6)",
    tahoeBackground: "linear-gradient(-45deg, #F5F5F7, #E5E5EA, #D1D1D6, #F5F5F7)"
  },
  darkMode: {
    name: "Modo Oscuro",
    themeColor: "#0A84FF",
    colorNavy: "#000000",
    colorDarkBlue: "#1C1C1E",
    colorMedBlue: "#2C2C2E",
    colorLightBlue: "#3A3A3C",
    colorOffWhite: "#F2F2F7",
    appleText: "#F2F2F7",
    appleTextMuted: "#8E8E93",
    appleGlassBorder: "rgba(255, 255, 255, 0.1)",
    appleGlass: "rgba(28, 28, 30, 0.6)",
    tahoeBackground: "linear-gradient(-45deg, #000000, #1C1C1E, #2C2C2E, #000000)"
  },
  cyberpunk: {
    name: "Cyberpunk",
    themeColor: "#FCE205",
    colorNavy: "#0B0C10",
    colorDarkBlue: "#1F2833",
    colorMedBlue: "#45A29E",
    colorLightBlue: "#66FCF1",
    colorOffWhite: "#C5C6C7",
    appleText: "#66FCF1",
    appleTextMuted: "#45A29E",
    appleGlassBorder: "rgba(102, 252, 241, 0.2)",
    appleGlass: "rgba(11, 12, 16, 0.8)",
    tahoeBackground: "linear-gradient(-45deg, #0B0C10, #1F2833, #000000, #0B0C10)"
  },
  nightImperial: {
    name: "Night & Imperial Red",
    themeColor: "#FB3640",
    colorNavy: "#000F08",
    colorDarkBlue: "#001A0F",
    colorMedBlue: "#FB3640",
    colorLightBlue: "#FF6B73",
    colorOffWhite: "#F0F5F2",
    appleText: "#F0F5F2",
    appleTextMuted: "#A0B2A8",
    appleGlassBorder: "rgba(251, 54, 64, 0.3)",
    appleGlass: "rgba(0, 15, 8, 0.7)",
    tahoeBackground: "linear-gradient(-45deg, #000F08, #1A0505, #000F08)"
  },
  whiskeyCoffee: {
    name: "Whiskey Sour & Coffee",
    themeColor: "#D28B38",
    colorNavy: "#1A0A0A",
    colorDarkBlue: "#3A1910",
    colorMedBlue: "#894A26",
    colorLightBlue: "#EACEAA",
    colorOffWhite: "#FDF8F5",
    appleText: "#EACEAA",
    appleTextMuted: "#894A26",
    appleGlassBorder: "rgba(210, 139, 56, 0.3)",
    appleGlass: "rgba(26, 10, 10, 0.7)",
    tahoeBackground: "linear-gradient(-45deg, #1A0A0A, #3A1910, #1A0A0A)"
  },
  amberWaters: {
    name: "Amber Glow & Silent Waters",
    themeColor: "#D17B46",
    colorNavy: "#16222A",
    colorDarkBlue: "#3F4E4F",
    colorMedBlue: "#A27B5C",
    colorLightBlue: "#F4F0E5",
    colorOffWhite: "#FFFFFF",
    appleText: "#F4F0E5",
    appleTextMuted: "#A27B5C",
    appleGlassBorder: "rgba(209, 123, 70, 0.3)",
    appleGlass: "rgba(22, 34, 42, 0.7)",
    tahoeBackground: "linear-gradient(-45deg, #16222A, #3F4E4F, #16222A)"
  },
  cherryNoir: {
    name: "Cherry Red & Noir Black",
    themeColor: "#810100",
    colorNavy: "#1B1717",
    colorDarkBlue: "#460000",
    colorMedBlue: "#810100",
    colorLightBlue: "#EDE8D0",
    colorOffWhite: "#FFFFFF",
    appleText: "#EDE8D0",
    appleTextMuted: "#A89F91",
    appleGlassBorder: "rgba(129, 1, 0, 0.4)",
    appleGlass: "rgba(27, 23, 23, 0.8)",
    tahoeBackground: "linear-gradient(-45deg, #1B1717, #460000, #1B1717)"
  }
};
