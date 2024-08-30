import React from "react";
import ReactEcharts from "echarts-for-react";
import { Slider, Box, Typography } from "@mui/material";

interface LaplacianGraphProps {
    meanSpeed: number;
    meanAbsoluteError: number; // b value
    epsilon: number;
    onEpsilonChange: (event: Event, newValue: number | number[]) => void;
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



const LaplacianGraph = ({ meanSpeed, meanAbsoluteError, epsilon, onEpsilonChange }: LaplacianGraphProps) => {
    const xValues = Array.from({ length: 61 }, (_, i) => i); // x from 0 to 60
    const laplacianData = xValues.map((x) => {
        return [
            x,
            (1 / (2 * meanAbsoluteError)) * Math.exp(-Math.abs(x - meanSpeed) / meanAbsoluteError)
        ];
    });

    const option: echarts.EChartsOption = {
        xAxis: {
            splitLine: { show: false },
            name: "x",
            nameLocation: "middle",
            nameGap: 25,
        },
        yAxis: {
            splitLine: { show: false },
            name: "Probability Distribution",
            nameLocation: "middle",
            nameGap: 45,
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
                                type: 'dotted', // Dotted line style
                                color: 'red',   // Line color
                                width: 2        // Line width
                            },
                            label: {
                                show: false,
                                formatter: `Mean Speed: ${meanSpeed}`,
                                position: 'insideEndTop',
                                color: 'red'
                            },
                            emphasis: {
                                lineStyle: {
                                    width: 2
                                }
                            }
                        }
                    ]
                }
            },
        ],

    };

    return (
        <Box>
            <ReactEcharts
                option={option}
                style={{ width: "80%", height: "300px" }}
            />
            <Typography gutterBottom>Epsilon</Typography>
            <Slider
                value={log10(epsilon)}
                onChange={(event, newValue) => onEpsilonChange(event, pow10(newValue as number))}
                step={null}
                marks={[
                    { value: log10(0.01) },
                    { value: log10(0.02) },
                    { value: log10(0.05)  },
                    { value: log10(0.1) },
                    { value: log10(0.2) },
                    { value: log10(0.5) },
                    { value: log10(1) },
                    { value: log10(2) },
                    { value: log10(5) },
                    { value: log10(10) },
                    { value: log10(20) },
                    { value: log10(50) },
                    { value: log10(100)}
                ]}
                min={log10(0.01)}
                max={log10(100)}
                scale={pow10}
                valueLabelFormat={(value) => valueLabelFormat(value)}
                valueLabelDisplay="auto"
                style={{ width: "60%" }}
            />
        </Box>
    );
};

export default LaplacianGraph;
