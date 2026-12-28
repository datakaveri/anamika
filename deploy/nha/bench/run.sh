#!/bin/bash
# sudo ./run.sh <size> <case> [memory limit, e.g. 16g] [repeat tag] - one SKALD run, one CSV line of results.
IMG=${IMG:-ghcr.io/datakaveri/skald:latest}; B=$(cd "$(dirname "$0")" && pwd); R=$B/results; mkdir -p $R
SIZE=$1; C=$2; MEM=$3; TAG=$SIZE-$C${MEM:+-$MEM}${4:+-$4}; D=$B/data/$SIZE.csv; W=$B/work/$TAG; N=skb-$TAG
rm -rf $W; mkdir -p $W/{config,data,keys,output,chunks}; cp $B/configs/$C.json $W/config/config.json; ln $D $W/data/data.csv
docker rm -f $N >/dev/null 2>&1; t0=$(date +%s.%N)
docker run -d --name $N --network none ${MEM:+--memory $MEM --memory-swap $MEM} --user 0:0 $(for d in config data keys output chunks; do echo -v $W/$d:/app/$d; done) $IMG >/dev/null
CG=/sys/fs/cgroup/system.slice/docker-$(docker inspect -f '{{.Id}}' $N).scope; pk=0; an=0; dk=0
while [ "$(docker inspect -f '{{.State.Running}}' $N)" = true ]; do
  v=$(cat $CG/memory.peak 2>/dev/null || echo 0); [ "$v" -gt "$pk" ] && pk=$v
  a=$(awk '$1=="anon"{print $2}' $CG/memory.stat 2>/dev/null); [ "${a:-0}" -gt "$an" ] && an=$a
  u=$(du -sb $W/chunks $W/output 2>/dev/null | awk '{s+=$1}END{print s+0}'); [ "$u" -gt "$dk" ] && dk=$u
  sleep 0.5
done
t1=$(date +%s.%N); rc=$(docker inspect -f '{{.State.ExitCode}}' $N); docker logs $N > $R/$TAG.log 2>&1; docker rm $N >/dev/null
cp $W/output/status.json $R/$TAG.status.json 2>/dev/null
out=$(ls -S $W/output/*.csv 2>/dev/null | head -1); [ -n "$out" ] && head -5 "$out" > $R/$TAG.head.csv
[ -s $R/results.csv ] || echo "run,rc,seconds,peak_mem_mb,peak_anon_mb,peak_scratch_mb,input_mb,output_mb" > $R/results.csv
echo "$TAG,$rc,$(python3 -c "print(round($t1-$t0,1))"),$((pk/1048576)),$((an/1048576)),$((dk/1048576)),$(($(stat -c %s $D)/1048576)),$(($(stat -c %s "$out" 2>/dev/null || echo 0)/1048576))" | tee -a $R/results.csv
[ -n "$KEEP" ] || rm -rf $W
