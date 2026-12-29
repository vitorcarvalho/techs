' =============================================================================
' src/game/main.bas
' Flappy Speccy — program entry point.
'
' Version: playable 48K/128K build — title, game loop, scoring, sound, game over.
'
' Session loop:
'   1. Reset screen, load bird UDG.
'   2. Show title (difficulty + mute).
'   3. Map difficulty to pipeGapSize and run one round.
'   4. Update session high score, show game over, repeat.
'
' Compilation (from repo root):
'   make
'   — or —
'   zxbc src/game/main.bas --tap --optimize 2 --machine 48 \
'        -o build/flappy_speccy.tap
'
' #include paths are relative to this file (src/game/).
' Boriel resolves SUB names in two passes, so include order does not affect
' call resolution — but keeping assets before screens aids readability.
' =============================================================================

#include "../../assets/sprites/bird_udg.bas"
#include "../screens/title.bas"
#include "game.bas"

' =============================================================================
' Global state
' =============================================================================
' All variables are explicitly typed.  The default Boriel type is a 40-bit
' floating-point value backed by the Spectrum ROM FP calculator — extremely
' slow on a 3.5 MHz Z80.  INTEGER (signed 16-bit) uses native CPU arithmetic
' and is the right choice for all game counters and positions.

DIM highScore AS INTEGER   ' best score seen this session (in-RAM; 48K has no FS)

' =============================================================================
' RunFlappySpeccy — full game session (callable from launcher or standalone)
' =============================================================================
' Initialises screen and UDG, then loops:
'   CLS → ShowTitle (sets selectedDifficulty) → map difficulty → RunGame → repeat.
' pipeGapSize is set from selectedDifficulty before each game:
'   1 = Easy (10 rows)  2 = Normal (8 rows, default)  3 = Hard (6 rows)
' When invoked from launcher.bas, LAUNCHER_MODE suppresses the standalone call.

SUB RunFlappySpeccy()
  BORDER 0 : PAPER 0 : INK 7 : BRIGHT 0 : FLASH 0
  LoadBirdUDG()
  highScore = 0
  DO
    CLS
    ShowTitle(highScore)
    ' Map selectedDifficulty → pipeGapSize (set in pipes.bas, used by DrawPipe/SpawnPipe)
    ' 1=Easy(10), 2=Normal(8), 3=Hard(6)
    pipeGapSize = 12 - (selectedDifficulty * 2)
    RunGame()
    ' Update session high score and show game-over screen (score is a global in game.bas)
    IF score > highScore THEN highScore = score
    ShowGameOver(score)
  LOOP
END SUB

' =============================================================================
' Standalone entry point
' =============================================================================
' Suppressed when compiled via launcher.bas (#define LAUNCHER_MODE).

#ifndef LAUNCHER_MODE
RunFlappySpeccy()
#endif
