#!/bin/sh
# Builds the 4-slide video, 6 s per slide. Usage: sh make-video.sh [music.mp3]
# With a music file, that ONE track plays under all 4 slides and fades out.
cd "$(dirname "$0")"
ffmpeg -y -v error -loop 1 -t 6 -i slide-1.png -loop 1 -t 6 -i slide-2.png -loop 1 -t 6 -i slide-3.png -loop 1 -t 6 -i slide-4.png \
  -filter_complex "[0][1][2][3]concat=n=4:v=1:a=0,fps=30,format=yuv420p[v]" -map "[v]" -c:v libx264 -crf 20 video-silent.mp4 || exit 1
if [ -n "$1" ]; then
  ffmpeg -y -v error -i video-silent.mp4 -stream_loop -1 -i "$1" -map 0:v -map 1:a -t 24 -af "afade=t=in:d=0.5,afade=t=out:st=22:d=2" -c:v copy -c:a aac -b:a 192k -movflags +faststart video-final.mp4
fi
