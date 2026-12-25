#!/bin/bash
# film.sh: films every shot of the trailer again from the build in .check/reeldist. Same seeds, so every frame number in plan.py stays right.
cd /d/Vinul/Game; export FROM=.check/reeldist
shot() { bash .check/tools/reel.sh "$1" "$2" 75 > art/build/reel/$1/log.txt 2>&1; for f in $(echo "$2" | sed 's/.*reel=//' | tr '|' '\n' | cut -d';' -f1); do ffmpeg -v error -y -framerate 60 -i art/build/reel/$1/$f.h264 -c copy -movflags faststart art/build/reel/$1-$f.mp4; done; echo "$1 $(date +%T) $(cut -c1-60 art/build/reel/$1/log.txt | tr '\n' '/')"; }
shot s1 "reel=leap;leap,drop;morning;4;49;6;x0.4|bill;billboard,gates;dusk;4;46;5;x0.4"
shot s2 "reel=heli;heli;evening;4;40;6;x0.4|dive;fly;evening;5;fly;6;x0.5"
shot s3 "reel=wreck;wreck;evening;4;59;5.5;x0.4|smash;office,breach;morning;5;46;5;x0.4"
shot s4 "map=forest&reel=falls;falls;day;4;46;5;x0.4|flip;ride;day;4;backflip;4;x0.4"
shot s5 "map=forest&reel=timber;timber;evening;4;64;5;x0.4|leap;leap;rain;4;40;4;x0.6"
shot a "reel=leap;leap,drop;morning;4;18;8|wall;wallrun,slant;evening;5;18;9|zip;zipline;day;4;18;9|crane;girder,rope;evening;7;18;9"
shot b "reel=collapse;collapse;day;4;18;9|train;train;evening;6;18;9"
shot c "reel=carnight;drive;nightRain;4;drive;13|carday;drive;evening;9;nitro;10|getin;drive;evening;4;enter;4.5"
shot d "reel=flynight;fly;night;3;fly;17|flyday;fly;evening;5;fly;14"
shot e "map=forest&reel=falls;falls;day;4;22;8|vine;vine,hollow;morning;5;18;9"
shot e "map=forest&reel=rocks;rockslide;rain;4;24;6|cable;cable;day;6;24;7"
shot f "map=forest&reel=ride;ride;evening;4;rides;9|flip;ride;day;4;backflip;4"
shot g "map=forest&reel=giant;ride;evening;6;giant;4.5|wild;fly;day;5;trunks;6"
shot h "map=forest&reel=cave;fly;evening;5;cave;4.5|whip;ride;rain;5;whip;3"
shot i "tour&hop=5&reel=tunnel;-;morning;4;30;8"
echo finished
