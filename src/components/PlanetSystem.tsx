import { useRef, useMemo, useEffect, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { processImageToVoxels, VoxelData } from '../utils/imageToVoxels';

interface PlanetSystemProps {
  imageUrl: string;
  radius: number;
  speed: number;
  angleOffset: number;
  planetColor: string;
}

export function PlanetSystem({ imageUrl, radius, speed, angleOffset, planetColor }: PlanetSystemProps) {
  const systemRef = useRef<THREE.Group>(null);
  const imageRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const [voxels, setVoxels] = useState<VoxelData[]>([]);

  useEffect(() => {
    processImageToVoxels(imageUrl, 32).then(setVoxels);
  }, [imageUrl]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    if (meshRef.current && voxels.length > 0) {
      voxels.forEach((voxel, i) => {
        // Adjust voxel scale/position
        dummy.position.set(voxel.x * 0.05, voxel.y * 0.05, voxel.z * 0.05);
        dummy.updateMatrix();
        meshRef.current!.setMatrixAt(i, dummy.matrix);
        meshRef.current!.setColorAt(i, color.set(voxel.color));
      });
      meshRef.current.instanceMatrix.needsUpdate = true;
      if (meshRef.current.instanceColor) {
        meshRef.current.instanceColor.needsUpdate = true;
      }
    }
  }, [voxels, dummy, color]);

  useFrame(({ clock }) => {
    if (systemRef.current) {
      // Orbit around black hole
      const t = clock.getElapsedTime() * speed + angleOffset;
      systemRef.current.position.x = Math.cos(t) * radius;
      systemRef.current.position.z = Math.sin(t) * radius;
      
      // Rotate the planet itself
      systemRef.current.rotation.y += 0.01;
    }
    
    if (imageRef.current) {
      // Image orbits the planet
      const t2 = clock.getElapsedTime() * 1.5;
      imageRef.current.position.x = Math.cos(t2) * 2;
      imageRef.current.position.z = Math.sin(t2) * 2;
      
      // Make the image always face the camera or rotate slowly
      imageRef.current.rotation.y += 0.02;
    }
  });

  return (
    <group ref={systemRef}>
      {/* The Planet */}
      <mesh>
        <sphereGeometry args={[1, 32, 32]} />
        <meshStandardMaterial color={planetColor} roughness={0.7} metalness={0.2} />
      </mesh>
      
      {/* The Voxel Image Moon */}
      {voxels.length > 0 && (
        <group ref={imageRef}>
          <instancedMesh ref={meshRef} args={[undefined, undefined, voxels.length]}>
            <boxGeometry args={[0.05, 0.05, 0.05]} />
            <meshStandardMaterial />
          </instancedMesh>
        </group>
      )}
    </group>
  );
}
