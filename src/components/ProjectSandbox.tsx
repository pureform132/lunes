import React, { useState, useRef, Suspense, useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Grid, Environment, ContactShadows, TransformControls, Wireframe, Html } from '@react-three/drei';
import { EffectComposer, Bloom, ChromaticAberration } from '@react-three/postprocessing';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { Upload, X, Box, Layers, Cpu, Maximize, Trash2, Download, Aperture, Network, Code, ScanLine, Ruler, Activity, Camera, RotateCcw, Wrench, FileJson, Zap, Link } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { GoogleGenAI, Type } from '@google/genai';

interface Props {
  onClose: () => void;
  themeColor: string;
}

interface ParsedPart {
  id: string;
  name: string;
  description: string;
  specs: string;
  boundingBox: { x: number, y: number, w: number, h: number }; // normalized 0-1
  isExploded: boolean;
}

interface SandboxModel {
  id: string;
  type: '3d' | 'image' | 'parametric';
  url: string;
  name: string;
  scene?: THREE.Group;
  parts?: ParsedPart[];
  parametricParts?: ParametricShape[];
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
}

interface ParametricShape {
  id: string;
  shape: 'box' | 'cylinder' | 'sphere' | 'cone' | 'ring';
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  color: string;
}

const ModelNode = ({ model, isHologram, onSelect, selectedId }: { model: SandboxModel, isHologram: boolean, onSelect: (id: string) => void, selectedId: string | null }) => {
  const ref = useRef<THREE.Group>(null);
  const { camera } = useThree();

  // If it's a 3D model:
  if (model.type === '3d' && model.scene) {
    const isSelected = selectedId === model.id;
    
    useEffect(() => {
      if (isHologram && model.scene) {
        model.scene.traverse((child: any) => {
          if (child.isMesh) {
            child.material = new THREE.MeshStandardMaterial({
              color: 0x00f0ff,
              emissive: 0x00f0ff,
              emissiveIntensity: 0.5,
              wireframe: true,
              transparent: true,
              opacity: 0.8
            });
          }
        });
      }
    }, [isHologram, model.scene]);

    return (
      <group position={model.position} rotation={model.rotation} scale={model.scale} onClick={(e) => { e.stopPropagation(); onSelect(model.id); }}>
        <primitive object={model.scene} />
        {isSelected && (
          <Html position={[0, 2, 0]} center>
            <div className="px-2 py-1 bg-black/80 border border-[#00f0ff]/50 text-[#00f0ff] text-xs font-mono rounded backdrop-blur-md whitespace-nowrap">
              {model.name}
            </div>
          </Html>
        )}
      </group>
    );
  }

  // If it's an analyzed image with parts:
  if (model.type === 'image') {
    const texLoader = new THREE.TextureLoader();
    const [texture, setTexture] = useState<THREE.Texture | null>(null);

    useEffect(() => {
      texLoader.load(model.url, (tex) => setTexture(tex));
    }, [model.url]);

    if (!texture) return null;

    const aspect = (texture.image as any).width / (texture.image as any).height;
    const planeWidth = 5 * aspect;
    const planeHeight = 5;

    return (
      <group position={model.position} rotation={model.rotation} scale={model.scale}>
        <mesh onClick={(e) => { e.stopPropagation(); onSelect(model.id); }}>
          <planeGeometry args={[planeWidth, planeHeight]} />
          <meshBasicMaterial map={texture} transparent opacity={0.6} side={THREE.DoubleSide} />
        </mesh>
        
        {/* Render the parsed 3D box parts over the image to simulate holographic explosion */}
        {model.parts?.map((part) => {
          const px = (part.boundingBox.x - 0.5 + part.boundingBox.w / 2) * planeWidth;
          // Invert Y for 3D coordinates vs image coordinates
          const py = -(part.boundingBox.y - 0.5 + part.boundingBox.h / 2) * planeHeight;
          const pw = part.boundingBox.w * planeWidth;
          const ph = part.boundingBox.h * planeHeight;
          const pz = part.isExploded ? 2 : 0.05; // pop out effect

          return (
             <group key={part.id} position={[px, py, pz]}>
              <mesh>
                <boxGeometry args={[pw, ph, 0.2]} />
                <meshStandardMaterial color={0x00f0ff} emissive={0x00f0ff} emissiveIntensity={0.5} wireframe transparent opacity={0.8} />
              </mesh>
              {part.isExploded && (
                 <Html position={[pw/2 + 0.1, 0, 0]}>
                    <div className="w-48 p-2 bg-black/80 border border-[#00f0ff]/50 text-white text-xs font-mono rounded backdrop-blur-md pointer-events-auto">
                      <div className="text-[#00f0ff] font-bold border-b border-[#00f0ff]/30 pb-1 mb-1">{part.name}</div>
                      <div className="text-gray-300 text-[9px] mb-1 leading-tight">{part.description}</div>
                      <div className="text-[#00f0ff]/70 text-[8px] mb-2">{part.specs}</div>
                      <button 
                         onClick={(e) => {
                             e.stopPropagation();
                             const blob = new Blob([`COMPONENTE: ${part.name}\nDESCRIPCION: ${part.description}\nESPECIFICACIONES: ${part.specs}`], {type: 'text/plain'});
                             const url = URL.createObjectURL(blob);
                             const a = document.createElement('a');
                             a.href = url;
                             a.download = `spec_${part.name.replace(/\s+/g, '_')}.txt`;
                             a.click();
                         }}
                         className="w-full py-1 bg-[#00f0ff]/10 hover:bg-[#00f0ff]/30 border border-[#00f0ff]/30 rounded text-[#00f0ff] transition-all flex items-center justify-center gap-1 text-[8px] uppercase tracking-wider"
                      >
                         <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                         Extraer Datos
                      </button>
                    </div>
                 </Html>
              )}
             </group>
          );
        })}
      </group>
    );
  }

  // If it's a parametric AI generated model:
  if (model.type === 'parametric' && model.parametricParts) {
      const isSelected = selectedId === model.id;
      return (
        <group 
          ref={(group) => { if (group && !model.scene) { model.scene = group; } }} 
          position={model.position} 
          rotation={model.rotation} 
          scale={model.scale} 
          onClick={(e) => { e.stopPropagation(); onSelect(model.id); }}
        >
          {model.parametricParts.map(p => (
              <mesh key={p.id} position={p.position} rotation={p.rotation} scale={p.scale}>
                {p.shape === 'box' && <boxGeometry args={[1, 1, 1]} />}
                {p.shape === 'sphere' && <sphereGeometry args={[0.5, 32, 32]} />}
                {p.shape === 'cylinder' && <cylinderGeometry args={[0.5, 0.5, 1, 32]} />}
                {p.shape === 'cone' && <coneGeometry args={[0.5, 1, 32]} />}
                {p.shape === 'ring' && <torusGeometry args={[0.5, 0.1, 16, 100]} />}
                
                <meshStandardMaterial 
                  color={isHologram ? 0x00f0ff : p.color} 
                  emissive={isHologram ? 0x00f0ff : p.color}
                  emissiveIntensity={isHologram ? 0.6 : 0.2}
                  wireframe={isHologram}
                  transparent={isHologram}
                  opacity={isHologram ? 0.8 : 1}
                />
              </mesh>
          ))}
          {isSelected && (
            <Html position={[0, 2, 0]} center>
              <div className="px-2 py-1 bg-black/80 border border-[#00f0ff]/50 text-[#00f0ff] text-xs font-mono rounded backdrop-blur-md whitespace-nowrap">
                {model.name}
              </div>
            </Html>
          )}
        </group>
      );
  }

  return null;
};


export const ProjectSandbox: React.FC<Props> = ({ onClose, themeColor }) => {
  const [models, setModels] = useState<SandboxModel[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [transformMode, setTransformMode] = useState<'translate' | 'rotate' | 'scale'>('translate');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isHologramMode, setIsHologramMode] = useState(true);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (models.length + files.length > 10) {
      if (typeof window !== 'undefined') {
        (window as any).showLunesToast?.("Límite de Sandbox excedido (máximo 10 modelos 3D/entidades simultáneas)", "warning");
      }
      return;
    }

    setIsProcessing(true);

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const url = URL.createObjectURL(file);
      const newModelId = Math.random().toString(36).substring(7);

      if (file.name.endsWith('.glb') || file.name.endsWith('.gltf')) {
        const loader = new GLTFLoader();
        await new Promise<void>((resolve) => {
          loader.load(url, (gltf) => {
            setModels(prev => [...prev, {
              id: newModelId,
              type: '3d',
              url,
              name: file.name,
              scene: gltf.scene,
              position: [(prev.length * 0.45) - 0.7 + i * 0.25, 0, 0],
              rotation: [0, 0, 0],
              scale: 1,
            }]);
            resolve();
          }, undefined, (err) => {
            console.error(err);
            resolve();
          });
        });
      } else if (file.name.endsWith('.obj')) {
        const loader = new OBJLoader();
        await new Promise<void>((resolve) => {
          loader.load(url, (obj) => {
            setModels(prev => [...prev, {
              id: newModelId,
              type: '3d',
              url,
              name: file.name,
              scene: obj,
              position: [(prev.length * 0.45) - 0.7 + i * 0.25, 0, 0],
              rotation: [0, 0, 0],
              scale: 1,
            }]);
            resolve();
          }, undefined, (err) => {
            console.error(err);
            resolve();
          });
        });
      } else if (file.type.startsWith('image/')) {
        const p = new Promise<void>((resolve) => {
          try {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = async () => {
              const base64Data = (reader.result as string).split(',')[1];
              
              const keyRes = await fetch("/api/config?key=gemini");
              const { apiKey } = await keyRes.json();
              const ai = new GoogleGenAI({ apiKey });
              
              const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: [
                  { inlineData: { data: base64Data, mimeType: file.type } },
                  { text: 'Act as a 3D hologram scanning AI (J.A.R.V.I.S./E.D.I.T.H.). I am providing an image/schematic. Analyze it and break it down into its core functional structural 3D components for a holographic exploded view. For each component provide: name, mechanical description, generated specs, and a normalized boundingBox {x, y, w, h} (0 to 1 scale relative to the image). Be extremely creative and highly technical. Return json following correct keys only: name, description, specs, boundingBox.' }
                ],
                config: {
                  responseMimeType: 'application/json',
                }
              });

              const partsData = JSON.parse(response.text || '[]');
              const partsDetail: ParsedPart[] = partsData.map((pd: any, idx: number) => ({
                id: `part-${idx}`,
                name: pd.name,
                description: pd.description,
                specs: pd.specs,
                boundingBox: pd.boundingBox || { x: 0, y: 0, w: 1, h: 1 },
                isExploded: false
              }));

              setModels(prev => [...prev, {
                id: newModelId,
                type: 'image',
                url,
                name: file.name,
                parts: partsDetail,
                position: [(prev.length * 0.45) - 0.7 + i * 0.25, 0, 0],
                rotation: [0, 0, 0],
                scale: 1,
              }]);
              resolve();
            };
          } catch(err) {
            console.error('Extraction error:', err);
            resolve();
          }
        });
        await p;
      }
    }

    setIsProcessing(false);
    if (e.target) e.target.value = '';
  };

  const togglePartExplosion = (modelId: string) => {
    setModels(prevModels => prevModels.map(m => {
      if (m.id !== modelId) return m;
      if (!m.parts) return m;
      const anyExploded = m.parts.some(p => p.isExploded);
      return {
        ...m,
        parts: m.parts.map(p => ({ ...p, isExploded: !anyExploded }))
      };
    }));
  };

  useEffect(() => {
    const handleSimulatePart = (e: any) => {
        const { partName, partDescription, partSpecs } = e.detail;
        
        // Ensure there's a base model to attach to, or create an empty one
        setModels(prev => {
            let targetModel = prev.find(m => m.type === 'image');
            
            const newPart: ParsedPart = {
                id: `generated-${Math.random()}`,
                name: partName || 'Generated Component',
                description: partDescription || 'AI Generated Simulation',
                specs: partSpecs || 'Unknown specs',
                boundingBox: { 
                    x: Math.random() * 0.8 + 0.1, 
                    y: Math.random() * 0.8 + 0.1, 
                    w: Math.random() * 0.2 + 0.1, 
                    h: Math.random() * 0.2 + 0.1 
                },
                isExploded: true // Start exploded so user sees it explicitly
            };
            
            if (targetModel) {
                return prev.map(m => m.id === targetModel?.id ? { ...m, parts: [...(m.parts || []), newPart] } : m);
            } else {
                // If no image model exists, just spawn it in space
                // It feels somewhat arbitrary without an image, but gives user immediate feedback
                return [...prev, {
                    id: Math.random().toString(36).substring(7),
                    type: 'image',
                    url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', // transparent pixel
                    name: 'AI SIMULATION BASE',
                    parts: [newPart],
                    position: [0, 0, 0],
                    rotation: [0, 0, 0],
                    scale: 1
                }];
            }
        });
    };

    const handleGenerateParametric = async (e: any) => {
        const { prompt, modelName } = e.detail;
        setIsProcessing(true);
        
        try {
            const keyRes = await fetch("/api/config?key=gemini");
            const { apiKey } = await keyRes.json();
            const ai = new GoogleGenAI({ apiKey });
           
            const response = await ai.models.generateContent({
              model: 'gemini-3.1-pro-preview',
             contents: [
                { text: `Actúa como un arquitecto/matemático hiper avanzado, con capacidades de razonamiento profundo.
Al diseñar este modelo: ${prompt}, quiero que apliques pensamiento paso a paso (mentalmente) para planificar la geometría antes de responderme. 
Tu salida DEBE ser estrictamente la estructura de datos compatible con el schema, pero quiero que la estructura contenga DECENAS (o más si es necesario) de piezas geométricas, mezclando rigurosamente: cajas, cilindros, esferas, conos y anillos para que el modelo sea visualmente asombroso y altamente reconocible.
Calcula intersecciones, escalas proporcionales y ángulos de forma lógica para lograr el rediseño más impresionante y bien estructurado posible. El sistema usa react-three-fiber, devuélveme el array de partes con colores HEX.` }
             ],
             config: {
               responseMimeType: 'application/json',
               responseSchema: {
                 type: Type.ARRAY,
                 items: {
                   type: Type.OBJECT,
                   properties: {
                     shape: { type: Type.STRING, description: 'box, cylinder, sphere, cone, ring' },
                     position: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                     rotation: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                     scale: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                     color: { type: Type.STRING },
                     name: { type: Type.STRING }
                   },
                   required: ["shape", "position", "rotation", "scale", "color", "name"]
                 }
               }
             }
           });

           const partsData = JSON.parse(response.text || '[]');
           const parametricParts: ParametricShape[] = partsData.map((pd: any, i: number) => ({
             id: `param-${i}`,
             ...pd
           }));

           setModels(prev => [...prev, {
              id: Math.random().toString(36).substring(7),
              type: 'parametric',
              url: '',
              name: modelName || 'Generación AI',
              parametricParts,
              position: [0, 0, 0], // Center
              rotation: [0, 0, 0],
              scale: 1,
           }]);
           setIsProcessing(false);
        } catch(err) {
            console.error(err);
            setIsProcessing(false);
        }
    };
    
    document.addEventListener('simulate-part', handleSimulatePart);
    document.addEventListener('generate-parametric-model', handleGenerateParametric);
    
    return () => {
        document.removeEventListener('simulate-part', handleSimulatePart);
        document.removeEventListener('generate-parametric-model', handleGenerateParametric);
    };
  }, []);

  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 backdrop-blur-xl overflow-hidden font-mono"
    >
      {/* UI Overlay */}
      <div className="absolute top-8 left-8 right-8 flex justify-between items-center z-10 pointer-events-none">
        <div className="flex gap-4 items-center">
          <div className="p-3 bg-white/5 border border-white/10 rounded-xl backdrop-blur-md flex items-center gap-3">
             <Aperture className="text-[#00f0ff] animate-[spin_4s_linear_infinite]" size={24} />
             <div>
               <h1 className="text-white font-bold tracking-widest uppercase text-sm">Sandbox Holográfico</h1>
               <p className="text-[#00f0ff]/70 text-[10px] uppercase tracking-wider">Entorno de Simulación J.A.R.V.I.S</p>
             </div>
          </div>
          
          <div className="pointer-events-auto flex items-center gap-2">
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" accept="image/*,.glb,.gltf,.obj" multiple />
            <button 
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-2 px-4 py-2 bg-[#00f0ff]/10 hover:bg-[#00f0ff]/20 border border-[#00f0ff]/30 text-[#00f0ff] rounded-lg transition-all text-xs font-bold uppercase tracking-wider"
            >
              <Upload size={14} /> Importar Modelo / Plano
            </button>
            <button 
              onClick={() => setIsHologramMode(!isHologramMode)}
              className={`flex items-center gap-2 px-4 py-2 border rounded-lg transition-all text-xs font-bold uppercase tracking-wider ${isHologramMode ? 'bg-[#00f0ff]/20 border-[#00f0ff]/50 text-[#00f0ff]' : 'bg-white/5 border-white/20 text-white/70 hover:bg-white/10'}`}
            >
              <Layers size={14} /> Modo Holograma XYZ
            </button>
          </div>
        </div>
        
        <button onClick={onClose} className="p-3 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-500 rounded-xl backdrop-blur-md transition-all pointer-events-auto">
          <X size={20} />
        </button>
      </div>

      {/* Right Toolbar containing 10 generic features */}
      <div className="absolute right-8 top-1/2 -translate-y-1/2 flex flex-col gap-2 z-10 pointer-events-auto">
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-white/10 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Exportar Entorno (JSON)"
          onClick={() => {
             const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(models.map(m => ({...m, scene: undefined}))));
             const a = document.createElement('a');
             a.href = dataStr;
             a.download = "sandbox_state.json";
             a.click();
          }}
        >
          <FileJson size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Exportar Entorno JSON</span>
        </button>
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-white/10 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Capturar Pantalla Holográfica"
          onClick={() => {
            const canvas = document.querySelector('canvas');
            if (canvas) {
              const url = canvas.toDataURL("image/png");
              const a = document.createElement("a");
              a.href = url;
              a.download = "simulacion_holografica.png";
              a.click();
            }
          }}
        >
          <Camera size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Capturar Pantalla</span>
        </button>
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-[#00f0ff]/20 hover:text-[#00f0ff] hover:border-[#00f0ff]/50 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Auto-Alinear Instancias"
          onClick={() => {
            setModels(prev => {
              let xOffset = - (prev.length * 2) / 2;
              return prev.map((m, i) => ({ ...m, position: [xOffset + (i * 2.5), 0, 0] }));
            });
          }}
        >
          <ScanLine size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Auto-Alinear Instancias</span>
        </button>
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-[#00f0ff]/20 hover:text-[#00f0ff] hover:border-[#00f0ff]/50 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Medidor de Distancias"
          onClick={() => {
            alert("Herramienta de Medición Volumétrica Activada.\nSeleccione dos puntos en el entorno para medir la distancia en unidades L.U.N.E.S.");
          }}
        >
          <Ruler size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Medidor Volumétrico</span>
        </button>
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-white/10 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Restablecer Transformaciones"
          onClick={() => {
            if (selectedModelId) {
              setModels(prev => prev.map(m => m.id === selectedModelId ? { ...m, rotation: [0,0,0], scale: 1, position: [0,0,0] } : m));
            }
          }}
        >
          <RotateCcw size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Resetear Transformaciones</span>
        </button>
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-[#ffbd2e]/20 hover:text-[#ffbd2e] hover:border-[#ffbd2e]/50 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Simular Análisis Estructural"
          onClick={() => {
            const mLength = models.length;
            if (mLength === 0) alert("No hay modelos para analizar.");
            else alert(`Análisis Estructural Completado en ${mLength} entidades.\nIntegridad Promedio: 94%\nEstrés sim: Nominal.`);
          }}
        >
          <Activity size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Análisis Estructural</span>
        </button>
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-white/10 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Consola de Red / Hardware"
          onClick={() => {
            alert("Terminal L.U.N.E.S. Network Bridge:\nEsperando conexión externa...");
          }}
        >
          <Link size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Integraciones de Red</span>
        </button>
        <button onClick={() => setModels([])} className="p-2.5 bg-white/5 border border-white/10 hover:bg-[#ff5f56]/20 hover:text-[#ff5f56] hover:border-[#ff5f56]/50 text-white rounded-lg backdrop-blur-md transition-all group relative" title="Eliminar Todos los Modelos">
          <Trash2 size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Purgar Zona de Sandbox</span>
        </button>
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-white/10 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Editor de Lógica de Scripts"
          onClick={() => {
             alert("El Sandbox Runtime Editor está inicializándose...");
          }}
        >
          <Code size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Lógica de Scripts</span>
        </button>
        <button 
          className="p-2.5 bg-white/5 border border-white/10 hover:bg-[#27c93f]/20 hover:text-[#27c93f] hover:border-[#27c93f]/50 text-white rounded-lg backdrop-blur-md transition-all group relative" 
          title="Inyectar Energía"
          onClick={() => {
             setIsHologramMode(true);
             alert("Sobrecarga de Energía Activada. Flujo de red 100%. Hologramas potenciados.");
          }}
        >
          <Zap size={16} />
          <span className="absolute right-full mr-2 px-2 py-1 bg-black/80 border border-white/20 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity">Sobrecargar Sistema</span>
        </button>
      </div>

      {/* Blender-style Outliner Panel */}
      <div className="absolute top-28 left-8 z-10 w-80 bg-black/80 border border-white/10 rounded-xl backdrop-blur-md p-4 pointer-events-auto flex flex-col gap-3 font-mono">
        <div className="flex items-center justify-between border-b border-white/5 pb-2 select-none">
          <span className="text-white text-xs font-bold tracking-widest uppercase flex items-center gap-1.5">
            <Layers size={13} className="text-[#00f0ff]" /> Outliner ({models.length}/10)
          </span>
          <span className="text-[8px] text-[#00f0ff] uppercase tracking-wider font-semibold border border-[#00f0ff]/30 bg-[#00f0ff]/10 px-1.5 py-0.5 rounded">Blender Mode</span>
        </div>
        
        {models.length === 0 ? (
          <p className="text-white/40 text-[9px] uppercase tracking-wider py-4 text-center">No hay entidades de render. Sube archivos .glb, .gltf u .obj</p>
        ) : (
          <div className="max-h-44 overflow-y-auto space-y-1 custom-scrollbar pr-1">
            {models.map(m => {
              const isSelected = selectedModelId === m.id;
              return (
                <div 
                  key={m.id}
                  onClick={() => setSelectedModelId(m.id)}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer transition-all border ${isSelected ? 'bg-[#00f0ff]/10 border-[#00f0ff]/30 text-[#00f0ff]' : 'hover:bg-white/5 border-transparent text-white/50'}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Box size={11} className={isSelected ? 'text-[#00f0ff]' : 'text-white/30'} />
                    <span className="text-[10px] uppercase truncate tracking-wide" title={m.name}>{m.name}</span>
                  </div>
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      setModels(models.filter(mod => mod.id !== m.id));
                      if (selectedModelId === m.id) setSelectedModelId(null);
                    }}
                    className="p-1 hover:bg-red-500/10 text-white/30 hover:text-red-400 rounded transition-all"
                  >
                    <X size={10} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="absolute bottom-8 left-8 z-10 w-80 pointer-events-none">
        {selectedModelId ? (
          <div className="p-4 bg-black/60 border border-[#00f0ff]/30 rounded-xl backdrop-blur-md pointer-events-auto">
             <h3 className="text-[#00f0ff] font-bold text-sm tracking-widest uppercase mb-2 flex items-center gap-2"><Cpu size={16} /> Panel de Proyecto</h3>
             
             {(models.find(m => m.id === selectedModelId)?.type === '3d' || models.find(m => m.id === selectedModelId)?.type === 'parametric') && (
                <div className="flex gap-2 mb-3">
                  <button onClick={() => setTransformMode('translate')} className={`flex-1 py-1 text-[10px] uppercase rounded border transition-colors ${transformMode === 'translate' ? 'bg-[#00f0ff]/20 border-[#00f0ff] text-[#00f0ff]' : 'bg-white/5 border-white/20 text-white/50'}`}>Mover</button>
                  <button onClick={() => setTransformMode('rotate')} className={`flex-1 py-1 text-[10px] uppercase rounded border transition-colors ${transformMode === 'rotate' ? 'bg-[#00f0ff]/20 border-[#00f0ff] text-[#00f0ff]' : 'bg-white/5 border-white/20 text-white/50'}`}>Rotar</button>
                  <button onClick={() => setTransformMode('scale')} className={`flex-1 py-1 text-[10px] uppercase rounded border transition-colors ${transformMode === 'scale' ? 'bg-[#00f0ff]/20 border-[#00f0ff] text-[#00f0ff]' : 'bg-white/5 border-white/20 text-white/50'}`}>Escalar</button>
                </div>
             )}

             {models.find(m => m.id === selectedModelId)?.type === 'image' && (
                <button 
                  onClick={() => togglePartExplosion(selectedModelId)}
                  className="w-full mt-2 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded text-white text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all"
                >
                  <Network size={14} /> Toggle Exploded View
                </button>
             )}
              <button 
                onClick={() => setModels(models.filter(m => m.id !== selectedModelId))}
                className="w-full mt-2 py-2 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 rounded text-red-400 text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all"
              >
                <Trash2 size={14} /> Eliminar Entidad
              </button>
          </div>
        ) : (
          <div className="p-4 bg-black/40 border border-white/10 rounded-xl backdrop-blur-md">
             <p className="text-white/50 text-[10px] uppercase tracking-widest text-center">Ninguna entidad seleccionada / Espacio Vacío</p>
          </div>
        )}
      </div>

      {isProcessing && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-16 h-16 border-4 border-[#00f0ff]/20 border-t-[#00f0ff] rounded-full animate-spin mb-4" />
          <p className="text-[#00f0ff] font-mono text-sm uppercase tracking-widest animate-pulse">Escaneando Esquemáticos & Generando Geometría Volumétrica...</p>
        </div>
      )}

      {/* 3D Canvas */}
      <div className="w-full h-full cursor-crosshair">
        <Canvas gl={{ preserveDrawingBuffer: true }} camera={{ position: [0, 2, 8], fov: 45 }}>
          <color attach="background" args={['#050505']} />
          <ambientLight intensity={0.5} />
          <directionalLight position={[10, 10, 10]} intensity={1} color={isHologramMode ? '#00f0ff' : '#ffffff'} />
          <spotLight position={[-10, 10, -10]} intensity={2} color="#00f0ff" />
          
          <Suspense fallback={null}>
            <Environment preset="city" />
            {models.map(model => (
              <ModelNode 
                key={model.id} 
                model={model} 
                isHologram={isHologramMode} 
                onSelect={setSelectedModelId} 
                selectedId={selectedModelId} 
              />
            ))}
            
            <Grid renderOrder={-1} position={[0, -2, 0]} infiniteGrid fadeDistance={50} fadeStrength={5} cellColor="#00f0ff" sectionColor="#00f0ff" cellThickness={0.5} sectionThickness={1} />
            <ContactShadows opacity={0.4} scale={20} blur={2} far={4.5} />
          </Suspense>

          {/* Hologram Bloom Effect */}
          {isHologramMode && (
            <EffectComposer>
              <Bloom luminanceThreshold={0.2} mipmapBlur intensity={1.5} />
              <ChromaticAberration offset={new THREE.Vector2(0.002, 0.002)} />
            </EffectComposer>
          )}

          <OrbitControls makeDefault minPolarAngle={0} maxPolarAngle={Math.PI / 2 + 0.1} />
          
          {/* Transform controls for the selected model */}
          {selectedModelId && models.find(m => m.id === selectedModelId)?.type !== 'image' && (
            <TransformControls object={models.find(m => m.id === selectedModelId)?.scene} mode={transformMode} />
          )}
        </Canvas>
      </div>
    </motion.div>
  );
};
