import React, { useEffect, useRef } from 'react';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  type ChartConfiguration,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip
);

Chart.defaults.color = '#A5A49A';
Chart.defaults.borderColor = '#2E2F2A';
Chart.defaults.font.family = '"Manrope", -apple-system, sans-serif';
Chart.defaults.font.size = 12;

interface ChartCanvasProps {
  config: ChartConfiguration;
  height?: number;
  ariaLabel: string;
}

export const ChartCanvas: React.FC<ChartCanvasProps> = ({
  config,
  height = 240,
  ariaLabel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    chartRef.current = new Chart(canvas, {
      ...config,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 240 },
        ...config.options,
        plugins: {
          legend: {
            labels: {
              color: '#A5A49A',
              boxWidth: 10,
              boxHeight: 10,
              padding: 14,
              font: { size: 11, family: '"Manrope", sans-serif' },
            },
            ...config.options?.plugins?.legend,
          },
          tooltip: {
            backgroundColor: '#181916',
            titleColor: '#F3F0E8',
            bodyColor: '#D8C69E',
            borderColor: '#34352F',
            borderWidth: 1,
            padding: 10,
            cornerRadius: 4,
            displayColors: true,
            ...config.options?.plugins?.tooltip,
          },
          ...config.options?.plugins,
        },
      },
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [config]);

  return (
    <div style={{ height }} className="relative w-full">
      <canvas ref={canvasRef} aria-label={ariaLabel} role="img" />
    </div>
  );
};
