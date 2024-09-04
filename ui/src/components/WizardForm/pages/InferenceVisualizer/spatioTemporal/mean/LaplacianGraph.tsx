/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import ReactEcharts from "echarts-for-react";
import { Slider, Box, Typography } from "@mui/material";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { setEpsilonValue } from "@/store/epsilonSlider/epsilonSliderSlice";

interface LaplacianGraphProps {
  meanSpeed: number;
  meanAbsoluteError: number; // b value
}

function log10(x: number): number {
  return Math.log10(x);
}

function pow10(x: number): number {
  return Math.pow(10, x);
}

function valueLabelFormat(value: number): string {
  return value.toFixed(2);
}

const marks = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].map(
  (mark) => {
    return {
      value: log10(mark),
    };
  }
);

const LaplacianGraph = ({
  meanSpeed,
  meanAbsoluteError,
}: LaplacianGraphProps) => {
  const epsilon = useSelector((state: RootState) => state.epsilonSlider.value);
  const dispatch = useDispatch();

  const handleEpsilonChange = (event: Event, newValue: number | number[]) => {
    const selectedEpsilon = pow10(newValue as number);
    dispatch(setEpsilonValue(selectedEpsilon));
  };

  const xValues = Array.from({ length: 61 }, (_, i) => i); // x from 0 to 60
  const laplacianData = xValues.map((x) => {
    return [
      x,
      (1 / (2 * meanAbsoluteError)) *
        Math.exp(-Math.abs(x - meanSpeed) / meanAbsoluteError),
    ];
  });

  const option: echarts.EChartsOption = {
    xAxis: {
      splitLine: { show: false },
    },
    yAxis: {
      splitLine: { show: false },
      axisLabel: {
        show: false,
      },
    },
    tooltip: {
      trigger: "axis",
      formatter: (params) => {
        return `<b>X:</b> ${params[0].data[0]} <br />
                      <b>Y:</b> ${params[0].data[1].toFixed(6)}`;
      },
    },
    series: [
      {
        data: laplacianData,
        type: "line",
        smooth: true,
        showSymbol: false,
        markLine: {
          data: [
            {
              xAxis: meanSpeed,
              lineStyle: {
                type: "dotted",
                color: "red",
                width: 2,
              },
              label: {
                show: false,
                formatter: `Mean Speed: ${meanSpeed}`,
                position: "insideEndTop",
                color: "red",
              },
              emphasis: {
                lineStyle: {
                  width: 2,
                },
              },
            },
          ],
        },
      },
    ],
    graphic: [
      {
        type: "text",
        left: "center",
        top: "bottom",
        style: {
          fill: "#333",
          overflow: "break",
          text: "X",
          font: "12px Microsoft YaHei",
        },
      },
      {
        type: "text",
        rotation: 1.5706,
        left: "left",
        top: "center",
        style: {
          fill: "#333",
          overflow: "break",
          text: "Probability Density",
          font: "12px Microsoft YaHei",
        },
      },
    ],
  };

  return (
    <Box>
      <ReactEcharts
        option={option}
        style={{ width: "400px", height: "300px" }}
      />
      <Typography gutterBottom>Epsilon</Typography>
      <Slider
        value={log10(epsilon)}
        onChange={handleEpsilonChange}
        step={null}
        marks={marks}
        min={log10(0.01)}
        max={log10(100)}
        scale={pow10}
        valueLabelFormat={(value) => valueLabelFormat(value)}
        valueLabelDisplay="auto"
        style={{ width: "63%" }}
      />
    </Box>
  );
};

export default LaplacianGraph;
