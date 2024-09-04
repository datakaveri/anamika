/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck

import ReactEcharts from "echarts-for-react";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";

const KAnonmymisedEChart = () => {
  const pipelineResponse = useSelector(getPipelineResponse);

  const data: any = [];
  const keys = Object.keys(pipelineResponse.users_per_bin);
  const values = Object.values(pipelineResponse.users_per_bin);

  values.map((el, index) => {
    data.push([...keys[index].match(/\d+/g), el, keys[index]]);
  });

  data.map(function (item: any) {
    return {
      value: item,
    };
  });

  const option: echarts.EChartsOption = {
    title: {
      text: "Users Per Bin",
      left: "center",
    },
    tooltip: {},
    toolbox: {
      left: "right",
      feature: {
        saveAsImage: {},
        dataView: {},
        magicType: {
          type: ["line", "bar"],
        },
      },
    },
    grid: {
      top: "10%",
      left: "8%",
      right: "4%",
      bottom: "10%",
    },
    xAxis: {
      scale: true,
    },
    yAxis: {},
    // legend: {},
    series: [
      {
        type: "custom",
        renderItem: function (_, api) {
          const yValue = api.value(2);
          const start = api.coord([api.value(0), yValue]);
          const size = api.size([api.value(1) - api.value(0), yValue]);
          const style = api.style();
          return {
            type: "rect",
            shape: {
              x: start[0],
              y: start[1],
              width: size[0],
              height: size[1],
            },
            style: style,
          };
        },
        label: {
          show: true,
          position: "top",
        },
        dimensions: ["from", "to", "value"],
        encode: {
          x: [0, 1],
          y: 2,
          tooltip: [0, 1, 2],
          itemName: 3,
        },
        data: data,
      },
    ],
    graphic: [
      {
        type: "text",
        z: 100,
        left: "center",
        top: "bottom",
        style: {
          fill: "#333",
          width: 220,
          overflow: "break",
          text: `Bins`,
          font: "20px Microsoft YaHei",
        },
      },
      {
        type: "text",
        rotation: 1.5706,
        z: 100,
        left: "1%",
        top: "middle",
        style: {
          fill: "#333",
          width: 220,
          overflow: "break",
          text: "No. of Users",
          font: "18px Microsoft YaHei",
        },
      },
    ],
  };

  return (
    <>
      <ReactEcharts
        option={option}
        style={{
          height: "400px",
          width: "800px",
        }}
        className="echart"
      />
    </>
  );
};

export default KAnonmymisedEChart;
