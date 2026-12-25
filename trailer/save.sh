#!/bin/bash
# save.sh: picture and sound together, once in full quality and once small enough for messages
cd "$(dirname "$0")/.."; P=art/build/reel/picture.mp4; S=art/build/reel/sound.wav; T=art/build/reel; C="-pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart"; Z="fps=30,scale=1280:720:flags=lanczos"
ffmpeg -v error -y -i $P -i $S -map 0:v -map 1:a -c:v libx264 -preset slow -crf 23 -aq-mode 3 -g 120 $C -c:a aac -b:a 256k -shortest $T/big.mp4 && mv $T/big.mp4 trailer/VOIDRUSH-trailer.mp4
ffmpeg -v error -y -i $P -vf "$Z" -c:v libx264 -preset slow -b:v 2500k -aq-mode 3 -pass 1 -passlogfile $T/pass -an -f null -
ffmpeg -v error -y -i $P -i $S -map 0:v -map 1:a -vf "$Z" -c:v libx264 -preset slow -b:v 2500k -maxrate 6M -bufsize 10M -aq-mode 3 -pass 2 -passlogfile $T/pass $C -c:a aac -b:a 128k -shortest $T/small.mp4 && mv $T/small.mp4 trailer/VOIDRUSH-trailer-small.mp4
ls -la trailer/*.mp4
