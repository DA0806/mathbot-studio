import { Canvas } from "@react-three/fiber";
import {
  OrbitControls,
  Line,
  OrthographicCamera,
  PerspectiveCamera,
} from "@react-three/drei";
import type { Vec } from "./core/motion";
import type { Segment } from "./core/gcode";
export default function View3D({
  position,
  segments,
  ortho,
}: {
  position: Vec;
  segments: Segment[];
  ortho: boolean;
}) {
  const box = (
    pos: [number, number, number],
    size: [number, number, number],
    color: string,
  ) => (
    <mesh position={pos}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} />
    </mesh>
  );
  return (
    <Canvas>
      <color attach="background" args={["#161d1c"]} />
      {ortho ? (
        <OrthographicCamera makeDefault position={[450, 400, 500]} zoom={1.2} />
      ) : (
        <PerspectiveCamera makeDefault position={[450, 400, 500]} fov={45} />
      )}
      <ambientLight intensity={1.3} />
      <directionalLight position={[100, 400, 200]} intensity={2} />
      <group position={[-165, 0, -152]}>
        {box([165, -8, 152], [350, 12, 325], "#495553")}
        {box([8, 80, 8], [16, 160, 16], "#778582")}
        {box([322, 80, 8], [16, 160, 16], "#778582")}
        {box([165, 150, position.y], [330, 16, 16], "#778582")}
        {box([position.x, 100, position.y], [25, 100, 25], "#8b9a95")}
        {box([position.x, position.z, position.y], [20, 30, 20], "#a7e15d")}
        <gridHelper
          position={[165, 0, 152]}
          args={[330, 22, "#43504c", "#293430"]}
        />
        {segments.length > 0 && (
          <Line
            points={[segments[0].from, ...segments.map((s) => s.to)].map(
              (p) => [p.x, p.z + 2, p.y],
            )}
            color="#a7e15d"
            lineWidth={1.5}
          />
        )}
      </group>
      <OrbitControls target={[0, 40, 0]} />
    </Canvas>
  );
}

export function PhysicalView3D({ pose, route }: { pose?: Vec; route: Vec[] }) {
  const point = (p: Vec): [number, number, number] => [
    p.x - 118.5,
    48 - p.z,
    p.y - 147.5,
  ];
  return (
    <Canvas aria-label="Vista 3D del área física y la trayectoria planificada">
      <color attach="background" args={["#161d1c"]} />
      <PerspectiveCamera makeDefault position={[380, 260, 420]} fov={45} />
      <ambientLight intensity={1.5} />
      <mesh position={[0, 24, 0]}>
        <boxGeometry args={[237, 48, 295]} />
        <meshBasicMaterial color="#778582" wireframe />
      </mesh>
      {route.length > 1 && (
        <Line points={route.map(point)} color="#a8e466" lineWidth={2} />
      )}
      {pose && (
        <mesh position={point(pose)}>
          <sphereGeometry args={[4, 12, 12]} />
          <meshStandardMaterial color="white" />
        </mesh>
      )}
      <OrbitControls target={[0, 24, 0]} />
    </Canvas>
  );
}
