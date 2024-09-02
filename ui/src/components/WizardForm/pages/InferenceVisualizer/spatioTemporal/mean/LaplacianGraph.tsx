import React from "react";
import ReactEcharts from "echarts-for-react";
import { Slider, Box, Typography } from "@mui/material";
import epsilonSliderSlice from "@/store/epsilonSlider/epsilonSliderSlice";
import { useDispatch,  useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { getPipelineStatus } from "@/store/pipeline/pipelineSlice";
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




const markVals = [log10(0.01),log10(0.02) ,log10(0.05),log10(0.1),log10(0.2),log10(0.5),log10(1),log10(2),log10(5),log10(10),
  log10(20),log10(50),log10(100)]




const LaplacianGraph = ({ meanSpeed, meanAbsoluteError,}: LaplacianGraphProps) => {
  const epsilon = useSelector((state: RootState) => state.epsilonSlider.value);
  const dispatch = useDispatch();
  const pipelineStatus = useSelector(getPipelineStatus);




  const handleEpsilonChange = (event: Event, newValue: number | number[]) => {
      const selectedEpsilon = pow10(newValue as number);
      dispatch(setEpsilonValue(selectedEpsilon));
  };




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
      },
      yAxis: {
          splitLine: { show: false },
          axisLabel:{
           show: false,
          }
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
                              type: 'dotted',
                              color: 'red', 
                              width: 2      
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
      ]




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
              onChange={handleEpsilonChange}
              step={null}
              marks={markVals.map((markVal) => ({
                  value: markVal,
              }))}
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
