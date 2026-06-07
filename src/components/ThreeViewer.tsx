import React, { useRef, useMemo, useState, useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { OrbitControls, Environment, ContactShadows, Html, useGLTF, Float } from '@react-three/drei';
import { X, Minus, Maximize2, Minimize2 } from 'lucide-react';

const planetRegistry: Record<string, { ref: React.RefObject<THREE.Group>, isOrbiting: boolean, color: string }> = {};
let apolloRef: THREE.Group | null = null;

interface VoxelData {
  color: THREE.Color;
  targetColor: THREE.Color;
  origPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  currPos: THREE.Vector3;
  speed: number;
  rotation: THREE.Euler;
}

function VoxelHologram({ url, themeColor, disassembled, planetIndex }: { url: string, themeColor: string, disassembled: boolean, planetIndex: number }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const groupRef = useRef<THREE.Group>(null);
  const [voxelData, setVoxelData] = useState<VoxelData[]>([]);
  
  const isHtmlModel = url.startsWith('data:text/html;base64,');
  const isVoxelModel = url.startsWith('data:application/json;base64,');
  const voxelSize = isVoxelModel ? 0.2 : 0.035;

  useEffect(() => {
    if (isHtmlModel) return;

    if (isVoxelModel) {
      try {
        const jsonStr = decodeURIComponent(escape(atob(url.split(',')[1])));
        const rawVoxels = JSON.parse(jsonStr);
        
        const voxels: VoxelData[] = [];
        rawVoxels.forEach((v: any) => {
          let x, y, z, colorStr;
          if (Array.isArray(v)) {
            x = v[0]; y = v[1]; z = v[2]; colorStr = v[3];
          } else {
            x = v.x; y = v.y; z = v.z; colorStr = v.color;
          }
          
          const posX = x * 0.2;
          const posY = y * 0.2;
          const posZ = z * 0.2;
          
          const planetRadius = 1.5;
          const radius = planetRadius + (Math.random() * 0.3 - 0.15);
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos((Math.random() * 2) - 1);
          
          const targetX = radius * Math.sin(phi) * Math.cos(theta);
          const targetY = radius * Math.sin(phi) * Math.sin(theta);
          const targetZ = radius * Math.cos(phi);

          voxels.push({
            color: new THREE.Color(colorStr),
            targetColor: new THREE.Color(),
            origPos: new THREE.Vector3(posX, posY, posZ),
            targetPos: new THREE.Vector3(targetX, targetY, targetZ),
            currPos: new THREE.Vector3(posX, posY, posZ),
            speed: 0.03 + Math.random() * 0.05,
            rotation: new THREE.Euler(0, 0, 0),
          });
        });
        
        applyPlanetLogic(voxels, planetIndex);
        setVoxelData(voxels);
      } catch (e) {
        console.error("Error parsing voxel data", e);
      }
      return;
    }

    const img = new Image();
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = "Anonymous";
    }
    img.src = url;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const size = 100; // Resolución optimizada (100x100 = max 10000 voxels)
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const aspect = img.width / img.height;
      const drawWidth = aspect > 1 ? size : size * aspect;
      const drawHeight = aspect > 1 ? size / aspect : size;
      const offsetX = (size - drawWidth) / 2;
      const offsetY = (size - drawHeight) / 2;

      ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
      const imgData = ctx.getImageData(0, 0, size, size).data;

      // Heurística para detectar el color de fondo (promedio de los bordes)
      let bgR = 0, bgG = 0, bgB = 0, edgeCount = 0;
      for (let i = 0; i < size; i++) {
        // Top and bottom edges
        for (let y of [0, size - 1]) {
          const idx = (y * size + i) * 4;
          bgR += imgData[idx]; bgG += imgData[idx+1]; bgB += imgData[idx+2]; edgeCount++;
        }
        // Left and right edges
        for (let x of [0, size - 1]) {
          const idx = (i * size + x) * 4;
          bgR += imgData[idx]; bgG += imgData[idx+1]; bgB += imgData[idx+2]; edgeCount++;
        }
      }
      bgR /= edgeCount; bgG /= edgeCount; bgB /= edgeCount;

      const voxels: VoxelData[] = [];
      
      // Encontrar el centro de masa del objeto para centrarlo
      let sumX = 0, sumY = 0, validCount = 0;

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 4;
          const r = imgData[i];
          const g = imgData[i + 1];
          const b = imgData[i + 2];
          const a = imgData[i + 3];

          // Distancia de color al fondo
          const colorDist = Math.sqrt(Math.pow(r - bgR, 2) + Math.pow(g - bgG, 2) + Math.pow(b - bgB, 2));
          const isBackground = colorDist < 40; // Umbral de similitud con el fondo

          // Ignorar píxeles transparentes, muy oscuros o que parezcan fondo
          if (a > 20 && (r > 15 || g > 15 || b > 15) && !isBackground) {
            sumX += x;
            sumY += y;
            validCount++;
          }
        }
      }

      const centerX = validCount > 0 ? sumX / validCount : size / 2;
      const centerY = validCount > 0 ? sumY / validCount : size / 2;

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 4;
          const r = imgData[i];
          const g = imgData[i + 1];
          const b = imgData[i + 2];
          const a = imgData[i + 3];

          const colorDist = Math.sqrt(Math.pow(r - bgR, 2) + Math.pow(g - bgG, 2) + Math.pow(b - bgB, 2));
          const isBackground = colorDist < 40;

          if (a > 20 && (r > 15 || g > 15 || b > 15) && !isBackground) {
            // Escala más pequeña para mayor densidad
            const posX = (x - centerX) * 0.04;
            const posY = -(y - centerY) * 0.04;
            // Mayor relieve basado en el brillo del píxel
            const brightness = (r + g + b) / (3 * 255);
            const posZ = (brightness * 0.4) + (Math.random() - 0.5) * 0.1; 

            const planetRadius = 1.2;
            const radius = planetRadius + (Math.random() * 0.2 - 0.1);
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos((Math.random() * 2) - 1);
            
            const targetX = radius * Math.sin(phi) * Math.cos(theta);
            const targetY = radius * Math.sin(phi) * Math.sin(theta);
            const targetZ = radius * Math.cos(phi);

            voxels.push({
              color: new THREE.Color(`rgb(${r},${g},${b})`),
              targetColor: new THREE.Color(),
              origPos: new THREE.Vector3(posX, posY, posZ),
              targetPos: new THREE.Vector3(targetX, targetY, targetZ),
              currPos: new THREE.Vector3(posX, posY, posZ),
              speed: 0.03 + Math.random() * 0.05,
              rotation: new THREE.Euler(0, 0, 0),
            });
          }
        }
      }
      
      applyPlanetLogic(voxels, planetIndex);
      setVoxelData(voxels);
    };
  }, [url, planetIndex]);

  const applyPlanetLogic = (voxels: VoxelData[], pIndex: number) => {
    voxels.forEach(voxel => {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos((Math.random() * 2) - 1);
      let pRadius = 1.0;
      let tColor = new THREE.Color();
      let tX = 0, tY = 0, tZ = 0;
      
      if (pIndex % 10 === 0) { // Mars
        pRadius = 0.8 + (Math.random() * 0.1);
        tColor.setHSL(0.03 + Math.random() * 0.05, 0.8, 0.4 + Math.random() * 0.2);
      } else if (pIndex % 10 === 1) { // Jupiter
        pRadius = 1.8 + (Math.random() * 0.1);
        const band = Math.sin(phi * 15) + Math.random() * 0.5;
        if (band > 0.5) tColor.setHex(0xc88b3a);
        else if (band > -0.5) tColor.setHex(0xd39c7e);
        else tColor.setHex(0xc9b5a4);
      } else if (pIndex % 10 === 2) { // Saturn
        pRadius = 1.4 + (Math.random() * 0.1);
        tColor.setHex(0xeaddb8);
        if (Math.random() > 0.75) {
          pRadius = 2.0 + Math.random() * 1.2;
          const ringTheta = Math.random() * Math.PI * 2;
          tX = pRadius * Math.cos(ringTheta);
          tY = (Math.random() - 0.5) * 0.1;
          tZ = pRadius * Math.sin(ringTheta);
          tColor.setHex(0xa89c8a);
        }
      } else if (pIndex % 10 === 3) { // Uranus
        pRadius = 1.2 + (Math.random() * 0.05);
        tColor.setHex(0x82b3d1);
      } else if (pIndex % 10 === 4) { // Neptune
        pRadius = 1.1 + (Math.random() * 0.05);
        tColor.setHex(0x274687);
        if (Math.random() > 0.9) tColor.setHex(0x1a2e5e);
      } else if (pIndex % 10 === 5) { // Venus
        pRadius = 0.95 + (Math.random() * 0.05);
        tColor.setHex(0xe3bb76);
      } else if (pIndex % 10 === 6) { // Mercury
        pRadius = 0.6 + (Math.random() * 0.05);
        tColor.setHex(0x8c8c8c);
      } else if (pIndex % 10 === 7) { // Earth
        pRadius = 1.0 + (Math.random() * 0.05);
        tColor.setHex(0x2b82c9);
        if (Math.random() > 0.6) tColor.setHex(0x4b9c4b);
      } else if (pIndex % 10 === 8) { // Pluto
        pRadius = 0.4 + (Math.random() * 0.05);
        tColor.setHex(0xdddddd);
      } else if (pIndex % 10 === 9) { // Black Hole
        const isDisk = Math.random() > 0.3; // 70% disk, 30% center
        if (isDisk) {
          // Accretion disk
          pRadius = 1.2 + Math.random() * 2.0; // Wide disk
          const ringTheta = Math.random() * Math.PI * 2;
          tX = pRadius * Math.cos(ringTheta);
          tY = (Math.random() - 0.5) * 0.05; // Very flat
          tZ = pRadius * Math.sin(ringTheta);
          // Color based on distance
          if (pRadius < 1.5) tColor.setHex(0xffffff);
          else if (pRadius < 2.2) tColor.setHex(0xffaa00);
          else tColor.setHex(0x882200);
        } else {
          // Event horizon
          pRadius = 0.8 * Math.cbrt(Math.random()); // Solid sphere
          tX = pRadius * Math.sin(phi) * Math.cos(theta);
          tY = pRadius * Math.sin(phi) * Math.sin(theta);
          tZ = pRadius * Math.cos(phi);
          tColor.setHex(0x000000);
        }
      }
      
      if (tX === 0 && tY === 0 && tZ === 0) {
        tX = pRadius * Math.sin(phi) * Math.cos(theta);
        tY = pRadius * Math.sin(phi) * Math.sin(theta);
        tZ = pRadius * Math.cos(phi);
      }
      
      voxel.targetPos = new THREE.Vector3(tX, tY, tZ);
      voxel.targetColor = tColor;
    });
  };

  useEffect(() => {
    if (!meshRef.current || voxelData.length === 0) return;
    voxelData.forEach((voxel, i) => {
      meshRef.current!.setColorAt(i, disassembled ? voxel.targetColor : voxel.color);
    });
    meshRef.current.instanceColor!.needsUpdate = true;
  }, [voxelData, disassembled]);

  // Dummy object for matrix calculations outside the loop
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    if (!meshRef.current || voxelData.length === 0) return;

    for (let i = 0; i < voxelData.length; i++) {
      const voxel = voxelData[i];
      const targetP = disassembled ? voxel.targetPos : voxel.origPos;
      
      // Manual lerp for performance
      voxel.currPos.x += (targetP.x - voxel.currPos.x) * voxel.speed;
      voxel.currPos.y += (targetP.y - voxel.currPos.y) * voxel.speed;
      voxel.currPos.z += (targetP.z - voxel.currPos.z) * voxel.speed;
      
      dummy.position.copy(voxel.currPos);
      
      if (disassembled) {
        voxel.rotation.x += 0.01;
        voxel.rotation.y += 0.01;
        dummy.rotation.copy(voxel.rotation);
      } else {
        voxel.rotation.x += (0 - voxel.rotation.x) * 0.1;
        voxel.rotation.y += (0 - voxel.rotation.y) * 0.1;
        voxel.rotation.z += (0 - voxel.rotation.z) * 0.1;
        dummy.rotation.copy(voxel.rotation);
      }

      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;

    if (groupRef.current) {
      if (disassembled) {
        const rotSpeeds = [0.02, 0.04, 0.03, 0.015, 0.025, 0.035, 0.01, 0.045, 0.02, 0.03];
        groupRef.current.rotation.y += rotSpeeds[planetIndex % 10];
        groupRef.current.rotation.x += 0.002;
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, 0, 0.05);
      } else {
        groupRef.current.rotation.y = THREE.MathUtils.lerp(groupRef.current.rotation.y, Math.sin(state.clock.elapsedTime * 0.2) * 0.2, 0.1);
        groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, 0, 0.1);
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, Math.sin(state.clock.elapsedTime * 1.5) * 0.1, 0.1);
      }
    }
  });

  if (isHtmlModel) {
    const htmlContent = decodeURIComponent(escape(atob(url.split(',')[1])));
    return (
      <group ref={groupRef} scale={0.01} position={[0, -2, 0]}>
        <Html transform wrapperClass="html-voxel-scene" distanceFactor={10} zIndexRange={[100, 0]}>
          <div style={{ width: '800px', height: '800px', background: 'transparent', borderRadius: '20px', overflow: 'hidden', border: `1px solid rgba(245, 230, 211, 0.1)`, boxShadow: `0 0 50px rgba(0,0,0,0.5)`, pointerEvents: 'auto' }}>
            <iframe srcDoc={htmlContent} style={{ width: '100%', height: '100%', border: 'none', background: 'transparent', pointerEvents: 'auto' }} />
          </div>
        </Html>
      </group>
    );
  }

  if (voxelData.length === 0) return null;

  return (
    <group ref={groupRef}>
      <instancedMesh 
        ref={meshRef} 
        args={[undefined, undefined, voxelData.length]} 
        castShadow 
        receiveShadow
      >
        <boxGeometry args={[voxelSize, voxelSize, voxelSize]} />
        <meshStandardMaterial 
          roughness={isVoxelModel ? 0.8 : 0.1}
          metalness={isVoxelModel ? 0.1 : 0.9}
          emissive={new THREE.Color(themeColor)}
          emissiveIntensity={isVoxelModel ? 0 : 0.4}
        />
      </instancedMesh>
    </group>
  );
}

function GrabbableModel({ url, themeColor, initialPosition, initialRotation, setOrbitEnabled, planetIndex }: { url: string, themeColor: string, initialPosition: [number, number, number], initialRotation: [number, number, number], setOrbitEnabled: (enabled: boolean) => void, planetIndex: number }) {
  const [disassembled, setDisassembled] = useState(false);
  const [grabbed, setGrabbed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const groupRef = useRef<THREE.Group>(null);
  const { camera, pointer, raycaster } = useThree();
  const plane = useMemo(() => new THREE.Plane(), []);
  const dragStart = useRef(0);
  const grabOffset = useRef(new THREE.Vector3());

  useEffect(() => {
    planetRegistry[url] = { ref: groupRef, isOrbiting: disassembled, color: themeColor };
    return () => {
      delete planetRegistry[url];
    };
  }, [url, themeColor]);

  useEffect(() => {
    if (planetRegistry[url]) {
      planetRegistry[url].isOrbiting = disassembled;
    }
  }, [disassembled, url]);

  useEffect(() => {
    setOrbitEnabled(!grabbed);
    if (hovered) document.body.style.cursor = grabbed ? 'grabbing' : 'grab';
    else document.body.style.cursor = 'auto';
    
    return () => { document.body.style.cursor = 'auto'; }
  }, [grabbed, hovered, setOrbitEnabled]);

  useFrame((state) => {
    if (grabbed && groupRef.current) {
      plane.setFromNormalAndCoplanarPoint(
        camera.getWorldDirection(new THREE.Vector3()),
        groupRef.current.position
      );
      raycaster.setFromCamera(pointer, camera);
      const intersectPoint = new THREE.Vector3();
      raycaster.ray.intersectPlane(plane, intersectPoint);
      if (intersectPoint) {
        const targetPos = intersectPoint.add(grabOffset.current);
        groupRef.current.position.lerp(targetPos, 0.2);
      }
    } else if (disassembled && groupRef.current) {
      // Orbit logic when disassembled
      const orbitRadii = [4.5, 6.5, 8.5, 10.5, 12.5, 14.5, 16.5, 18.5, 20.5, 22.5];
      const orbitSpeeds = [0.015, 0.012, 0.01, 0.008, 0.007, 0.006, 0.005, 0.004, 0.003, 0.002];
      const orbitTilts = [0.1, -0.15, 0.2, -0.25, 0.3, -0.1, 0.15, -0.2, 0.25, -0.3];
      
      const targetOrbitRadius = orbitRadii[planetIndex % 10];
      const orbitSpeed = orbitSpeeds[planetIndex % 10];
      const orbitTilt = orbitTilts[planetIndex % 10];
      
      const currentPos = groupRef.current.position;
      
      let currentAngle = Math.atan2(currentPos.z / Math.cos(orbitTilt), currentPos.x);
      currentAngle += orbitSpeed; 
      
      const currentPlaneRadius = Math.sqrt(currentPos.x * currentPos.x + Math.pow(currentPos.z / Math.cos(orbitTilt), 2));
      const newRadius = THREE.MathUtils.lerp(currentPlaneRadius, targetOrbitRadius, 0.02);
      
      if (newRadius > 0.1) {
        const targetX = Math.cos(currentAngle) * newRadius;
        const targetZ = Math.sin(currentAngle) * newRadius * Math.cos(orbitTilt);
        const targetY = -Math.sin(currentAngle) * newRadius * Math.sin(orbitTilt);
        
        groupRef.current.position.x = targetX;
        groupRef.current.position.z = targetZ;
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, targetY, 0.05);
      }
    }
  });

  return (
    <group ref={groupRef} position={initialPosition} rotation={initialRotation}>
      {/* Control Node */}
      <group position={[0, 2.2, 0]} scale={hovered ? 1.2 : 1.0}>
        <mesh 
          onPointerOver={(e) => { e.stopPropagation(); setHovered(true); }}
          onPointerOut={(e) => { e.stopPropagation(); setHovered(false); }}
          onPointerDown={(e) => {
            e.stopPropagation();
            setGrabbed(true);
            dragStart.current = Date.now();
            
            if (groupRef.current) {
              plane.setFromNormalAndCoplanarPoint(
                camera.getWorldDirection(new THREE.Vector3()),
                groupRef.current.position
              );
              raycaster.setFromCamera(pointer, camera);
              const intersectPoint = new THREE.Vector3();
              raycaster.ray.intersectPlane(plane, intersectPoint);
              if (intersectPoint) {
                grabOffset.current.copy(groupRef.current.position).sub(intersectPoint);
              }
            }
            
            const target = e.target as Element;
            if (target.setPointerCapture) target.setPointerCapture(e.pointerId);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            setGrabbed(false);
            const target = e.target as Element;
            if (target.releasePointerCapture) target.releasePointerCapture(e.pointerId);
            
            if (Date.now() - dragStart.current < 200) {
              setDisassembled(prev => !prev);
            }
          }}
        >
          <octahedronGeometry args={[0.25, 0]} />
          <meshStandardMaterial color={themeColor} emissive={themeColor} emissiveIntensity={grabbed ? 2 : (hovered ? 1 : 0.5)} wireframe={grabbed} />
        </mesh>
        <mesh>
          <octahedronGeometry args={[0.35, 0]} />
          <meshStandardMaterial color={themeColor} emissive={themeColor} emissiveIntensity={0.2} wireframe transparent opacity={0.5} />
        </mesh>
        {/* Visual connection line */}
        <mesh position={[0, -1.1, 0]}>
          <cylinderGeometry args={[0.01, 0.01, 2.2]} />
          <meshStandardMaterial color={themeColor} emissive={themeColor} emissiveIntensity={0.8} transparent opacity={0.3} />
        </mesh>
      </group>

      <VoxelHologram 
        url={url} 
        themeColor={themeColor} 
        disassembled={disassembled} 
        planetIndex={planetIndex}
      />
    </group>
  );
}

function Apollo11() {
  const localRef = useRef<THREE.Group>(null);
  const [isControlled, setIsControlled] = useState(false);
  const keys = useRef<{ [key: string]: boolean }>({});
  
  useEffect(() => {
    apolloRef = localRef.current;
    
    const handleKeyDown = (e: KeyboardEvent) => { keys.current[e.key.toLowerCase()] = true; };
    const handleKeyUp = (e: KeyboardEvent) => { keys.current[e.key.toLowerCase()] = false; };
    
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    
    return () => { 
      apolloRef = null; 
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  useFrame(({ clock }) => {
    if (!localRef.current) return;
    
    if (isControlled) {
      const speed = 0.2;
      const rotSpeed = 0.05;
      
      if (keys.current['w'] || keys.current['arrowup']) {
        localRef.current.translateZ(speed);
      }
      if (keys.current['s'] || keys.current['arrowdown']) {
        localRef.current.translateZ(-speed);
      }
      if (keys.current['a'] || keys.current['arrowleft']) {
        localRef.current.rotation.y += rotSpeed;
      }
      if (keys.current['d'] || keys.current['arrowright']) {
        localRef.current.rotation.y -= rotSpeed;
      }
      if (keys.current[' ']) {
        localRef.current.position.y += speed;
      }
      if (keys.current['shift']) {
        localRef.current.position.y -= speed;
      }
    } else {
      const t = clock.elapsedTime * 0.4;
      const x = Math.sin(t) * 12 + Math.cos(t * 0.5) * 4;
      const z = Math.cos(t * 0.8) * 12 + Math.sin(t * 0.3) * 4;
      const y = Math.sin(t * 1.2) * 5;
      
      localRef.current.position.set(x, y, z);
      
      const nextT = t + 0.01;
      const nextX = Math.sin(nextT) * 12 + Math.cos(nextT * 0.5) * 4;
      const nextZ = Math.cos(nextT * 0.8) * 12 + Math.sin(nextT * 0.3) * 4;
      const nextY = Math.sin(nextT * 1.2) * 5;
      
      localRef.current.lookAt(nextX, nextY, nextZ);
    }
  });

  return (
    <group 
      ref={localRef} 
      scale={0.15} 
      onClick={(e) => {
        e.stopPropagation();
        setIsControlled(!isControlled);
      }}
      onPointerOver={() => document.body.style.cursor = 'pointer'}
      onPointerOut={() => document.body.style.cursor = 'auto'}
    >
      {isControlled && (
        <Html position={[0, 2, 0]} center>
          <div className="bg-black/80 text-white px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap border border-green-500/50">
            CONTROL MANUAL ACTIVO (WASD + Shift/Espacio)
          </div>
        </Html>
      )}
      {/* Service Module */}
      <mesh position={[0, 0, -1]} rotation={[Math.PI/2, 0, 0]}>
        <cylinderGeometry args={[0.5, 0.5, 2, 16]} />
        <meshStandardMaterial color={isControlled ? "#4ade80" : "#dddddd"} metalness={0.8} roughness={0.2} />
      </mesh>
      {/* Command Module */}
      <mesh position={[0, 0, 0.5]} rotation={[-Math.PI/2, 0, 0]}>
        <coneGeometry args={[0.5, 1, 16]} />
        <meshStandardMaterial color="#aaaaaa" metalness={0.9} roughness={0.1} />
      </mesh>
      {/* Engine bell */}
      <mesh position={[0, 0, -2.2]} rotation={[Math.PI/2, 0, 0]}>
        <cylinderGeometry args={[0.3, 0.1, 0.5, 16]} />
        <meshStandardMaterial color="#333333" metalness={0.5} roughness={0.8} />
      </mesh>
      {/* Gold foil part */}
      <mesh position={[0, 0, 1.2]}>
        <boxGeometry args={[0.8, 0.8, 0.8]} />
        <meshStandardMaterial color="#ffd700" metalness={0.6} roughness={0.4} />
      </mesh>
    </group>
  );
}

function CyberCar() {
  const localRef = useRef<THREE.Group>(null);
  const [isControlled, setIsControlled] = useState(false);
  const keys = useRef<{ [key: string]: boolean }>({});
  
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { keys.current[e.key.toLowerCase()] = true; };
    const handleKeyUp = (e: KeyboardEvent) => { keys.current[e.key.toLowerCase()] = false; };
    
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    
    return () => { 
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  useFrame(({ clock }) => {
    if (!localRef.current) return;
    
    if (isControlled) {
      const speed = 0.15;
      const rotSpeed = 0.05;
      
      if (keys.current['w'] || keys.current['arrowup']) {
        localRef.current.translateZ(speed);
      }
      if (keys.current['s'] || keys.current['arrowdown']) {
        localRef.current.translateZ(-speed);
      }
      if (keys.current['a'] || keys.current['arrowleft']) {
        localRef.current.rotation.y += rotSpeed;
      }
      if (keys.current['d'] || keys.current['arrowright']) {
        localRef.current.rotation.y -= rotSpeed;
      }
      
      // Keep car on the ground (y = -3)
      localRef.current.position.y = -3;
    } else {
      const t = clock.elapsedTime * 0.2;
      const radius = 15;
      localRef.current.position.x = Math.sin(t) * radius;
      localRef.current.position.z = Math.cos(t) * radius;
      localRef.current.position.y = -3;
      localRef.current.rotation.y = t + Math.PI / 2;
    }
  });

  return (
    <group 
      ref={localRef} 
      scale={0.3} 
      onClick={(e) => {
        e.stopPropagation();
        setIsControlled(!isControlled);
      }}
      onPointerOver={() => document.body.style.cursor = 'pointer'}
      onPointerOut={() => document.body.style.cursor = 'auto'}
    >
      {isControlled && (
        <Html position={[0, 3, 0]} center>
          <div className="bg-black/80 text-white px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap border border-cyan-500/50">
            COCHE ACTIVO (WASD)
          </div>
        </Html>
      )}
      {/* Body */}
      <mesh position={[0, 0.5, 0]}>
        <boxGeometry args={[2, 0.5, 4]} />
        <meshStandardMaterial color={isControlled ? "#06b6d4" : "#ff0055"} metalness={0.8} roughness={0.2} />
      </mesh>
      {/* Cabin */}
      <mesh position={[0, 1, -0.5]}>
        <boxGeometry args={[1.8, 0.6, 2]} />
        <meshStandardMaterial color="#111111" metalness={0.9} roughness={0.1} />
      </mesh>
      {/* Wheels */}
      {[-1, 1].map((x, i) => (
        [-1.2, 1.2].map((z, j) => (
          <mesh key={`wheel-${i}-${j}`} position={[x * 1.1, 0.2, z]} rotation={[0, 0, Math.PI/2]}>
            <cylinderGeometry args={[0.4, 0.4, 0.2, 16]} />
            <meshStandardMaterial color="#222" roughness={0.9} />
          </mesh>
        ))
      ))}
    </group>
  );
}

function MiniMapRenderer({ themeColor }: { themeColor: string }) {
  useFrame(() => {
    const canvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const centerX = width / 2;
    const centerY = height / 2;
    const scale = Math.min(width, height) / 35; // 35 units mapped to canvas

    ctx.clearRect(0, 0, width, height);

    // Draw radar rings
    ctx.strokeStyle = `${themeColor}40`;
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(centerX, centerY, i * 3.5 * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Draw crosshairs
    ctx.beginPath();
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, height);
    ctx.moveTo(0, centerY);
    ctx.lineTo(width, centerY);
    ctx.stroke();

    // Draw core
    ctx.fillStyle = themeColor;
    ctx.beginPath();
    ctx.arc(centerX, centerY, 3, 0, Math.PI * 2);
    ctx.fill();

    // Draw planets
    Object.values(planetRegistry).forEach(planet => {
      if (planet.ref.current) {
        const pos = planet.ref.current.position;
        const mapX = centerX + pos.x * scale;
        const mapY = centerY + pos.z * scale;

        ctx.fillStyle = planet.isOrbiting ? planet.color : '#ffffff';
        ctx.beginPath();
        ctx.arc(mapX, mapY, planet.isOrbiting ? 3 : 2, 0, Math.PI * 2);
        ctx.fill();
        
        if (planet.isOrbiting) {
          ctx.strokeStyle = planet.color;
          ctx.beginPath();
          ctx.arc(mapX, mapY, 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    });
    
    // Draw Apollo 11
    if (apolloRef) {
      const pos = apolloRef.position;
      const mapX = centerX + pos.x * scale;
      const mapY = centerY + pos.z * scale;
      ctx.fillStyle = '#aaaaaa';
      ctx.beginPath();
      ctx.moveTo(mapX, mapY - 3);
      ctx.lineTo(mapX + 2, mapY + 2);
      ctx.lineTo(mapX - 2, mapY + 2);
      ctx.fill();
    }
  });
  return null;
}

export function ArcReactor({ themeColor, isSpeaking }: { themeColor: string, isSpeaking: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const ring3Ref = useRef<THREE.Mesh>(null);
  const shellRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (groupRef.current) {
      groupRef.current.rotation.y = t * 0.2;
      groupRef.current.rotation.z = Math.sin(t * 0.5) * 0.05;
      groupRef.current.position.y = Math.sin(t * 1.5) * 0.2;
      
      const targetScale = isSpeaking ? 2.5 + Math.sin(t * 15) * 0.1 : 2.5;
      groupRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.1);
    }
    if (coreRef.current) {
      const scale = isSpeaking ? 1 + Math.sin(t * 15) * 0.1 : 1 + Math.sin(t * 2) * 0.02;
      coreRef.current.scale.setScalar(scale);
      (coreRef.current.material as THREE.MeshStandardMaterial).emissiveIntensity = isSpeaking ? 4 + Math.sin(t * 20) : 2 + Math.sin(t * 3) * 0.5;
    }
    if (shellRef.current) {
      shellRef.current.rotation.x = t * 0.5;
      shellRef.current.rotation.y = t * 0.8;
    }
    if (ring1Ref.current) {
      ring1Ref.current.rotation.x = t * 0.8;
      ring1Ref.current.rotation.y = t * 0.6;
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.x = -t * 0.5;
      ring2Ref.current.rotation.z = t * 0.9;
    }
    if (ring3Ref.current) {
       ring3Ref.current.rotation.y = -t * 1.5;
    }
  });

  return (
    <group ref={groupRef}>
      <Float speed={2} rotationIntensity={0.5} floatIntensity={1}>
        {/* Core Singularity */}
        <mesh ref={coreRef}>
          <octahedronGeometry args={[0.5, 2]} />
          <meshStandardMaterial 
            color="#ffffff" 
            emissive={themeColor} 
            emissiveIntensity={2.5} 
            transparent 
            opacity={0.9} 
          />
        </mesh>
        
        {/* Energy Shell */}
        <mesh ref={shellRef}>
          <icosahedronGeometry args={[0.8, 1]} />
          <meshPhysicalMaterial 
             color="#000000"
             metalness={0.9}
             roughness={0.1}
             transmission={0.9}
             thickness={0.5}
             ior={2.0}
             wireframe={true}
          />
        </mesh>
        
        {/* Holographic orbital rings */}
        <mesh ref={ring1Ref}>
          <torusGeometry args={[1.5, 0.02, 16, 100]} />
          <meshBasicMaterial color={themeColor} transparent opacity={0.6} />
        </mesh>
        <mesh ref={ring2Ref}>
          <torusGeometry args={[1.8, 0.03, 16, 100]} />
          <meshBasicMaterial color={themeColor} transparent opacity={0.4} />
        </mesh>
        <mesh ref={ring3Ref} rotation-x={Math.PI / 2}>
          <torusGeometry args={[1.2, 0.05, 16, 20]} />
          <meshStandardMaterial color="#222" metalness={1} roughness={0.2} emissive={themeColor} emissiveIntensity={0.5} wireframe />
        </mesh>
        
        <pointLight color={themeColor} intensity={isSpeaking ? 8 : 4} distance={20} />
      </Float>
    </group>
  );
}

export function FaceHologram({ themeColor, isSpeaking, isLoading }: { themeColor: string, isSpeaking: boolean, isLoading: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const ringRef1 = useRef<THREE.Mesh>(null);
  const ringRef2 = useRef<THREE.Mesh>(null);
  const ringRef3 = useRef<THREE.Mesh>(null);
  
  // Particles for emotion
  const particlesRef = useRef<THREE.Points>(null);
  const particleCount = 200;
  const positions = useMemo(() => {
    const pos = new Float32Array(particleCount * 3);
    for(let i=0; i<particleCount; i++) {
        // Place in a spherical distribution
        const r = 2.5 + Math.random() * 2;
        const theta = Math.random() * 2 * Math.PI;
        const phi = Math.acos(2 * Math.random() - 1);
        pos[i*3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i*3+1] = r * Math.sin(phi) * Math.sin(theta);
        pos[i*3+2] = r * Math.cos(phi);
    }
    return pos;
  }, []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    
    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(t * 1.5) * 0.1;
    }

    // Outer crystalline shell
    if (outerRef.current) {
      outerRef.current.rotation.y = t * 0.1;
      outerRef.current.rotation.x = t * 0.05;
      const scale = 1 + Math.sin(t * 2) * 0.02;
      outerRef.current.scale.setScalar(scale);
    }

    // Inner wireframe shape
    if (innerRef.current) {
      innerRef.current.rotation.y = -t * 0.2;
      innerRef.current.rotation.z = t * 0.15;
      
      let targetScale = 1;
      if (isSpeaking) {
        targetScale = 1 + (Math.sin(t * 30) * Math.cos(t * 15)) * 0.3;
      } else if (isLoading) {
        targetScale = 1 + Math.sin(t * 10) * 0.15;
      } else {
        targetScale = 1 + Math.sin(t * 2) * 0.05;
      }
      innerRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.1);
    }

    // The blazing core
    if (coreRef.current) {
      coreRef.current.rotation.x = t * 0.3;
      coreRef.current.rotation.y = t * 0.3;
      
      // Throbbing core effect
      const coreThrobs = isSpeaking ? Math.sin(t * 20) * 0.2 : (isLoading ? Math.sin(t * 8) * 0.1 : Math.sin(t * 3) * 0.05);
      const cScale = 0.8 + coreThrobs;
      coreRef.current.scale.lerp(new THREE.Vector3(cScale, cScale, cScale), 0.1);
      
      const mat = coreRef.current.material as THREE.MeshStandardMaterial;
      if (mat) {
         let targetEmi = isSpeaking ? 8.0 : (isLoading ? 4.0 : 2.0);
         mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, targetEmi, 0.1);
      }
    }

    if (ringRef1.current && ringRef2.current && ringRef3.current) {
      ringRef1.current.rotation.x = Math.PI / 2 + Math.sin(t * 0.5) * 0.2;
      ringRef1.current.rotation.y = t * 0.2;
      
      ringRef2.current.rotation.x = Math.PI / 3 + Math.cos(t * 0.4) * 0.3;
      ringRef2.current.rotation.y = -t * 0.3;

      ringRef3.current.rotation.x = Math.PI / 4 + Math.sin(t * 0.3) * 0.4;
      ringRef3.current.rotation.y = t * 0.4;

      const ringScale = isSpeaking ? 1.2 : (isLoading ? 1.1 : 1.0);
      ringRef1.current.scale.lerp(new THREE.Vector3(ringScale, ringScale, ringScale), 0.1);
      ringRef2.current.scale.lerp(new THREE.Vector3(ringScale*1.1, ringScale*1.1, ringScale*1.1), 0.1);
      ringRef3.current.scale.lerp(new THREE.Vector3(ringScale*1.2, ringScale*1.2, ringScale*1.2), 0.1);
    }
    
    // Dynamic particles
    if (particlesRef.current) {
      particlesRef.current.rotation.y = t * 0.05;
      const positions = particlesRef.current.geometry.attributes.position.array as Float32Array;
      for(let i=0; i<particleCount; i++) {
        const i3 = i * 3;
        const x = positions[i3];
        const z = positions[i3+2];
        const angle = Math.atan2(z, x) + (isSpeaking ? 0.05 : (isLoading ? 0.02 : 0.005));
        const radius = Math.sqrt(x*x + z*z);
        positions[i3] = Math.cos(angle) * radius;
        positions[i3+2] = Math.sin(angle) * radius;
        positions[i3+1] += Math.sin(t * 2 + i) * 0.01;
      }
      particlesRef.current.geometry.attributes.position.needsUpdate = true;
    }
  });

  return (
    <group ref={groupRef} scale={1.8}>
      {/* Outer Crystalline Shell */}
      <mesh ref={outerRef}>
        <icosahedronGeometry args={[1.5, 2]} />
        <meshPhysicalMaterial 
          color="#000000"
          metalness={1.0}
          roughness={0.05}
          transmission={0.95}
          thickness={1.5}
          ior={2.5}
          clearcoat={1.0}
          clearcoatRoughness={0.05}
          envMapIntensity={3.0}
          transparent={true}
          opacity={0.8}
        />
      </mesh>
      
      {/* Inner Complex Wireframe matrix */}
      <mesh ref={innerRef}>
        <torusKnotGeometry args={[0.8, 0.2, 128, 16]} />
        <meshStandardMaterial 
          color={themeColor}
          emissive={themeColor}
          emissiveIntensity={1}
          wireframe={true}
          transparent={true}
          opacity={0.6}
        />
      </mesh>

      {/* The blazing core singularity */}
      <mesh ref={coreRef}>
        <icosahedronGeometry args={[0.5, 3]} />
        <meshStandardMaterial 
          color={"#ffffff"}
          emissive={themeColor}
          emissiveIntensity={4}
          roughness={0.2}
          metalness={0.8}
        />
      </mesh>

      {/* Dynamic Orbital Rings */}
      <mesh ref={ringRef1}>
        <torusGeometry args={[2.0, 0.005, 16, 100]} />
        <meshBasicMaterial color={themeColor} transparent opacity={isSpeaking ? 0.8 : 0.3} />
      </mesh>
      <mesh ref={ringRef2}>
        <torusGeometry args={[2.2, 0.01, 16, 100]} />
        <meshBasicMaterial color={themeColor} transparent opacity={isSpeaking ? 0.6 : 0.2} />
      </mesh>
      <mesh ref={ringRef3}>
        <torusGeometry args={[2.4, 0.015, 16, 100]} />
        <meshBasicMaterial color={themeColor} transparent opacity={isSpeaking ? 0.4 : 0.1} />
      </mesh>
      
      {/* Aura Light */}
      <pointLight color={themeColor} intensity={isSpeaking ? 10 : 4} distance={20} />
      
      {/* Energy Particles */}
      <points ref={particlesRef}>
        <bufferGeometry>
          <bufferAttribute 
            attach="attributes-position" 
            count={particleCount} 
            array={positions} 
            itemSize={3} 
          />
        </bufferGeometry>
        <pointsMaterial 
          size={0.05} 
          color={themeColor} 
          transparent 
          opacity={isSpeaking ? 1.0 : (isLoading ? 0.6 : 0.3)} 
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </points>
    </group>
  );
}

useGLTF.preload('https://raw.githubusercontent.com/mrdoob/three.js/master/examples/models/gltf/RobotExpressive/RobotExpressive.glb');

interface ThreeViewerProps {
  images: string[];
  themeColor: string;
  isSpeaking?: boolean;
  isLoading?: boolean;
  isFullscreen?: boolean;
  renderedImages?: string[];
  setRenderedImages?: (images: string[]) => void;
  mode?: string;
  onClose?: () => void;
  model3D?: string | null;
  setModel3D?: (url: string | null) => void;
}

function Model3DLoader({ url, themeColor, onClose }: { url: string; themeColor: string; onClose: () => void }) {
  const { scene } = useGLTF(url) as any;
  const [error, setError] = useState<string | null>(null);
  const clonedScene = useMemo(() => {
    try {
      const clone = scene.clone(true);
      clone.traverse((child: any) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      return clone;
    } catch (e) { setError(String(e)); return null; }
  }, [scene]);
  
  if (error) {
    return (
      <Html center>
        <div className="bg-[#1a1a1a] text-[#ff5f56] px-4 py-2 rounded-xl text-xs font-mono border border-[rgba(255,255,255,0.08)]">
          Error cargando modelo: {error}
        </div>
      </Html>
    );
  }
  
  if (!clonedScene) return null;
  
  return (
    <>
      <primitive object={clonedScene} position={[0, -0.5, 0]} scale={1.5} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2, 0]} receiveShadow>
        <planeGeometry args={[20, 20]} />
        <meshStandardMaterial color="#111" transparent opacity={0.3} />
      </mesh>
      <Html position={[0, 2, 0]} center>
        <button onClick={onClose} className="bg-[#1a1a1a]/80 text-[#8e8e8e] hover:text-[#ececec] px-3 py-1.5 rounded-lg text-[10px] font-mono tracking-wider border border-[rgba(255,255,255,0.08)] transition-all duration-150 hover:scale-105 active:scale-95">
          QUITAR MODELO
        </button>
      </Html>
    </>
  );
}

function CameraAdjuster({ imageCount, isFullscreen }: { imageCount: number, isFullscreen: boolean }) {
  const { camera, size, controls } = useThree();
  
  useEffect(() => {
    if (size.width === 0 || size.height === 0) return;

    let targetZ = 8;

    if (imageCount > 0) {
      // Calculate the maximum orbit radius currently in use
      const orbitRadii = [4.5, 6.5, 8.5, 10.5, 12.5, 14.5, 16.5, 18.5, 20.5, 22.5];
      const maxRadius = orbitRadii[Math.min(imageCount - 1, 9)];
      
      // Add some padding to the radius
      const paddedRadius = maxRadius * 1.5;
      
      // Calculate required Z distance based on FOV and aspect ratio
      const fovInRadians = (camera as THREE.PerspectiveCamera).fov * (Math.PI / 180);
      const aspect = size.width / size.height;
      
      // The camera needs to be far enough so that the paddedRadius fits in both width and height
      const distanceForHeight = paddedRadius / Math.tan(fovInRadians / 2);
      const distanceForWidth = paddedRadius / (Math.tan(fovInRadians / 2) * aspect);
      
      targetZ = Math.max(distanceForHeight, distanceForWidth);
      
      // If not in fullscreen, we might want to pull back even more to make it look like a thumbnail
      if (!isFullscreen) {
        targetZ *= 1.8;
      }
    }
    
    // Animate camera to new position
    const startZ = camera.position.z;
    const startTime = performance.now();
    const duration = 1000; // 1 second animation
    
    let animationFrameId: number;

    const animateCamera = (time: number) => {
      const elapsed = time - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      // Easing function (easeOutCubic)
      const easeProgress = 1 - Math.pow(1 - progress, 3);
      
      camera.position.z = startZ + (targetZ - startZ) * easeProgress;
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      
      if (controls) {
        (controls as any).update();
      }
      
      if (progress < 1) {
        animationFrameId = requestAnimationFrame(animateCamera);
      }
    };
    
    animationFrameId = requestAnimationFrame(animateCamera);

    return () => {
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
    };
    
  }, [imageCount, isFullscreen, camera, size.width, size.height, controls]);
  
  return null;
}

function CursorLight({ themeColor }: { themeColor: string }) {
  const { viewport, mouse } = useThree();
  const lightRef = useRef<THREE.PointLight>(null);
  
  useFrame((state) => {
    if (lightRef.current) {
      const x = (mouse.x * viewport.width) / 2;
      const y = (mouse.y * viewport.height) / 2;
      lightRef.current.position.set(x, y, 2);
    }
  });
  
  return <pointLight ref={lightRef} intensity={2} color={themeColor} distance={10} />;
}

export default function ThreeViewer({ images = [], themeColor, isSpeaking = false, isLoading = false, isFullscreen = false, renderedImages = [], setRenderedImages = () => {}, mode = 'normal', onClose, model3D = null, setModel3D }: ThreeViewerProps) {
  const [orbitEnabled, setOrbitEnabled] = useState(true);
  const [isHtmlFullscreen, setIsHtmlFullscreen] = useState(false);

  const handleRender = () => {
    setRenderedImages(images);
  };

  const isBusy = isLoading || isSpeaking;
  const canRender = images.length > 0 && !isBusy;

  const htmlModels = renderedImages.filter(url => url.startsWith('data:text/html;base64,'));
  const hasHtmlModel = htmlModels.length > 0;

  if (hasHtmlModel) {
    const htmlContent = decodeURIComponent(escape(atob(htmlModels[0].split(',')[1])));
    return (
      <div className={`${isHtmlFullscreen ? 'fixed inset-0 z-[100]' : 'w-full h-full absolute inset-0 z-50'} bg-[transparent] flex flex-col animate-in fade-in duration-500`}>
        <div className="h-12 border-b border-[var(--apple-glass-border)] flex items-center px-4 shrink-0 bg-[var(--apple-glass)] justify-between shadow-md">
          <div className="flex gap-2 w-24">
            <div 
              className="w-3.5 h-3.5 rounded-full bg-[#ff5f56] border border-[#e0443e] cursor-pointer hover:bg-[#ff4c42] flex items-center justify-center group transition-colors"
              onClick={() => {
                setIsHtmlFullscreen(false);
                setRenderedImages(renderedImages.filter(url => !url.startsWith('data:text/html;base64,')));
              }}
              title="Cerrar Visualizador X"
            >
              <X size={8} className="opacity-0 group-hover:opacity-100 text-[#4c0000]" strokeWidth={3} />
            </div>
            <div 
              className="w-3.5 h-3.5 rounded-full bg-[#ffbd2e] border border-[#dea123] cursor-pointer hover:bg-[#ffb01f] flex items-center justify-center group transition-colors" 
              title="Minimizar"
              onClick={() => {
                setIsHtmlFullscreen(false);
                setRenderedImages(renderedImages.filter(url => !url.startsWith('data:text/html;base64,')));
              }}
            >
              <Minus size={8} className="opacity-0 group-hover:opacity-100 text-[#5a3e00]" strokeWidth={3} />
            </div>
            <div 
              className="w-3.5 h-3.5 rounded-full bg-[#27c93f] border border-[#1aab29] cursor-pointer hover:bg-[#25c03b] flex items-center justify-center group transition-colors" 
              title={isHtmlFullscreen ? "Restaurar" : "Maximizar"}
              onClick={() => setIsHtmlFullscreen(!isHtmlFullscreen)}
            >
              {isHtmlFullscreen ? (
                <Minimize2 size={6} className="opacity-0 group-hover:opacity-100 text-[#004d00]" strokeWidth={3} />
              ) : (
                <Maximize2 size={6} className="opacity-0 group-hover:opacity-100 text-[#004d00]" strokeWidth={3} />
              )}
            </div>
          </div>
          <div className="flex-1 text-center text-[13px] font-bold tracking-[0.2em] flex items-center justify-center gap-4">
            <span className="text-[var(--apple-text)]">VISUALIZADOR X</span>
            <span className="text-[var(--apple-glass-border)]">|</span>
            <span style={{ color: themeColor }} className="animate-pulse drop-shadow-[0_0_8px_rgba(211,152,88,0.3)]">EXTREME RENDER</span>
          </div>
          <div className="w-24 flex justify-end">
          </div>
        </div>
        <div className="flex-1 relative bg-[transparent]">
          <iframe srcDoc={htmlContent} className="w-full h-full border-none" sandbox="allow-scripts allow-same-origin" />
        </div>
      </div>
    );
  }

  return (
    <div 
      className="w-full h-full rounded-2xl overflow-hidden border border-[var(--apple-glass-border)] bg-[var(--apple-glass)]/40 backdrop-blur-xl relative shadow-2xl select-none animate-fade-in-scale" 
      style={{ boxShadow: `0 0 40px ${themeColor}20` }}
    >
      {isFullscreen && onClose && (
        <button onClick={onClose} className="absolute top-4 left-4 z-20 p-2 rounded-lg bg-[#1a1a1a]/80 hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95 border border-[rgba(255,255,255,0.06)]">
          <X size={16} />
        </button>
      )}
      <div className="absolute top-4 left-4 z-10 flex items-center gap-2" style={{ marginLeft: isFullscreen && onClose ? '44px' : '0' }}>
        <div className={`w-2 h-2 rounded-full ${isSpeaking ? 'animate-ping' : isLoading ? 'animate-pulse' : 'opacity-50'}`} style={{ backgroundColor: themeColor }} />
        <span className="font-mono text-xs tracking-widest text-[var(--apple-text)] uppercase">
          {renderedImages.length > 0 ? 'RENDERIZADO HOLOGRÁFICO MÚLTIPLE' : isSpeaking ? 'L.U.N.E.S HABLANDO' : isLoading ? 'L.U.N.E.S PROCESANDO' : 'L.U.N.E.S EN ESPERA'}
        </span>
      </div>

      <div className="absolute top-4 right-4 z-10">
        <button 
          onClick={handleRender}
          disabled={!canRender}
          className={`px-4 py-1.5 rounded-lg font-mono text-xs tracking-widest transition-all border ${canRender ? 'bg-[var(--apple-glass-border)] hover:bg-[var(--apple-text-muted)] border-[var(--apple-text-muted)] text-[var(--apple-text)] cursor-pointer' : 'bg-[var(--apple-glass)]/20 border-[var(--apple-glass-border)] text-[var(--apple-text-muted)] cursor-not-allowed'}`}
          style={canRender ? { borderColor: themeColor, boxShadow: `0 0 10px ${themeColor}40` } : {}}
        >
          RENDERIZAR
        </button>
      </div>
      
      {renderedImages.length > 0 && (
        <div className="absolute bottom-4 left-0 right-0 z-10 flex flex-col items-center pointer-events-none gap-2">
          <span className="font-mono text-[10px] tracking-widest text-[var(--apple-text-muted)] bg-[var(--apple-glass)]/50 px-3 py-1 rounded-full border border-[var(--apple-glass-border)] uppercase">
            ARRASTRE EL NODO SUPERIOR PARA MOVER EL MODELO
          </span>
          <span className="font-mono text-[10px] tracking-widest text-[var(--apple-text-muted)] bg-[var(--apple-glass)]/50 px-3 py-1 rounded-full border border-[var(--apple-glass-border)] uppercase">
            CLIC EN EL NODO PARA CONVERTIR EN PLANETA ORBITAL
          </span>
        </div>
      )}

      <div className="absolute bottom-4 right-4 z-10 bg-[var(--apple-glass)]/60 backdrop-blur-md border border-[var(--apple-glass-border)] p-2 rounded-xl shadow-lg pointer-events-none">
        <div className="text-[8px] font-mono text-[var(--apple-text-muted)] mb-1 text-center tracking-widest uppercase">RADAR ORBITAL</div>
        <canvas id="minimap-canvas" width={100} height={100} className="rounded-full border border-[var(--apple-glass-border)]" style={{ backgroundColor: '#00000080' }} />
      </div>
      
      <Canvas camera={{ position: [0, 0, 8], fov: 50 }}>
        <CameraAdjuster imageCount={renderedImages.length} isFullscreen={isFullscreen} />
        <CursorLight themeColor={themeColor} />
        <ambientLight intensity={0.4} />
        <spotLight position={[10, 10, 10]} angle={0.15} penumbra={1} intensity={1.5} castShadow />
        <pointLight position={[-10, -10, -10]} intensity={0.5} />
        
        <React.Suspense fallback={null}>
          <Environment preset="city" />
        </React.Suspense>

        {/* Always show the Obsidian Core / Hologram */}
        <group position={[0, renderedImages.length > 0 ? 2 : 0, 0]} scale={renderedImages.length > 0 ? 0.6 : 1.5}>
          {mode === 'serio' ? (
            <ArcReactor themeColor={themeColor} isSpeaking={isSpeaking} />
          ) : (
            <FaceHologram themeColor={themeColor} isSpeaking={isSpeaking} isLoading={isLoading} />
          )}
        </group>

        {model3D && setModel3D && (
          <React.Suspense fallback={null}>
            <Model3DLoader url={model3D} themeColor={themeColor} onClose={() => setModel3D(null)} />
          </React.Suspense>
        )}

        {/* Render up to 10 images */}
        {renderedImages.slice(0, 10).map((url, index) => {
          const orbitRadii = [4.5, 6.5, 8.5, 10.5, 12.5, 14.5, 16.5, 18.5, 20.5, 22.5];
          const radius = orbitRadii[index % 10];
          const angle = (index / Math.min(renderedImages.length, 10)) * Math.PI * 2;
          const x = Math.sin(angle) * radius;
          const z = Math.cos(angle) * radius;
          
          const orbitTilts = [0.1, -0.15, 0.2, -0.25, 0.3, -0.1, 0.15, -0.2, 0.25, -0.3];
          
          return (
            <React.Fragment key={url}>
              {/* Orbit Ring */}
              <mesh rotation={[Math.PI / 2 + orbitTilts[index % 10], 0, 0]}>
                <ringGeometry args={[radius - 0.02, radius + 0.02, 64]} />
                <meshBasicMaterial color={themeColor} transparent opacity={0.15} side={THREE.DoubleSide} />
              </mesh>
              
              <GrabbableModel 
                url={url}
                themeColor={themeColor}
                initialPosition={[x, -1, z]}
                initialRotation={[0, angle, 0]}
                setOrbitEnabled={setOrbitEnabled}
                planetIndex={index}
              />
            </React.Fragment>
          );
        })}
        
        <ContactShadows position={[0, -3.5, 0]} opacity={0.5} scale={20} blur={2.5} far={4} color={themeColor} />
        <Apollo11 />
        <CyberCar />
        <MiniMapRenderer themeColor={themeColor} />
        
        <OrbitControls 
          makeDefault
          enableZoom={isFullscreen} 
          enablePan={isFullscreen} 
          enabled={orbitEnabled}
          minPolarAngle={Math.PI / 4} 
          maxPolarAngle={Math.PI / 1.5}
          autoRotate={!isFullscreen || renderedImages.length === 0}
          autoRotateSpeed={!isFullscreen ? 1.5 : 0.5}
        />
      </Canvas>
    </div>
  );
}
