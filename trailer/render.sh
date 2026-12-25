#!/bin/bash
# render.sh: the whole picture in four parts at once, joined to art/build/reel/picture.mp4
cd /d/Vinul/Game; T=art/build/reel/parts; mkdir -p $T; N=$(python -c "import sys; sys.path.insert(0,'trailer'); import plan; print(plan.FRAMES)"); : > $T/list.txt
for i in 0 1 2 3; do python trailer/cut.py $((N*i/4)) $((N*(i+1)/4)) $T/$i.mp4 > $T/$i.txt 2>&1 & echo "file '$i.mp4'" >> $T/list.txt; done; wait
grep -h "done\|Error\|error:" $T/?.txt | grep -v "muxing\|closing\|trailer:\|Broken"; ffmpeg -v error -y -f concat -i $T/list.txt -c copy art/build/reel/picture.mp4 && ffprobe -v error -show_entries format=duration,size -of csv=p=0 art/build/reel/picture.mp4
