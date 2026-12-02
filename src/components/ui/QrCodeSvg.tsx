import React, { useMemo } from 'react';
import QRCode from 'qrcode';

export interface QrCodeSvgProps {
  value: string;
  size?: number;
  margin?: number;
  fgColor?: string;
  bgColor?: string;
  ariaLabel?: string;
  className?: string;
}

export const QrCodeSvg: React.FC<QrCodeSvgProps> = ({
  value,
  size = 112,
  margin = 2,
  fgColor = '#0F172A',
  bgColor = '#FFFFFF',
  ariaLabel = 'QR code',
  className = '',
}) => {
  const qrGeometry = useMemo(() => {
    const safeValue = (value || '').trim() || 'EMPTY';
    try {
      const model = QRCode.create(safeValue, { errorCorrectionLevel: 'M' });
      const moduleCount = model.modules.size;
      const data = model.modules.data;
      const pathParts: string[] = [];

      for (let row = 0; row < moduleCount; row += 1) {
        for (let col = 0; col < moduleCount; col += 1) {
          if (data[row * moduleCount + col]) {
            pathParts.push(`M${col + margin},${row + margin}h1v1h-1z`);
          }
        }
      }

      return {
        viewSize: moduleCount + margin * 2,
        pathData: pathParts.join(''),
      };
    } catch {
      return {
        viewSize: 21 + margin * 2,
        pathData: '',
      };
    }
  }, [value, margin]);

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      width={size}
      height={size}
      viewBox={`0 0 ${qrGeometry.viewSize} ${qrGeometry.viewSize}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect
        x={0}
        y={0}
        width={qrGeometry.viewSize}
        height={qrGeometry.viewSize}
        fill={bgColor}
      />
      {qrGeometry.pathData && <path d={qrGeometry.pathData} fill={fgColor} />}
    </svg>
  );
};
