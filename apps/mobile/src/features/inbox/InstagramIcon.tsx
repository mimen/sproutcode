import { useId } from "react";
import Svg, { Circle, Defs, G, LinearGradient, Rect, Stop } from "react-native-svg";

/** Instagram's own mark, beside the real ones of the other apps a message goes out through. */
export function InstagramIcon({ size }: { readonly size: number }) {
  const gradient = useId();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        <LinearGradient id={gradient} x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor="#FEDA75" />
          <Stop offset="0.3" stopColor="#FA7E1E" />
          <Stop offset="0.55" stopColor="#D62976" />
          <Stop offset="0.8" stopColor="#962FBF" />
          <Stop offset="1" stopColor="#4F5BD5" />
        </LinearGradient>
      </Defs>
      <Rect width={24} height={24} rx={6} fill={`url(#${gradient})`} />
      <G fill="none" stroke="#fff" strokeWidth={1.8}>
        <Rect x={5} y={5} width={14} height={14} rx={4.2} />
        <Circle cx={12} cy={12} r={3.3} />
      </G>
      <Circle cx={16} cy={8} r={1} fill="#fff" />
    </Svg>
  );
}
