@echo off
REM Atalho de duplo clique no Windows.
REM
REM O painel inteiro e' o mesmo start.command do macOS: manter dois launchers
REM em linguagens diferentes garantiria que um dos dois ficasse para tras. Este
REM arquivo so' encontra o bash do Git e entrega o script para ele.
REM
REM A janela do console e' quem mantem o painel no ar — fecha-la desliga tudo.

setlocal
set "BASH=C:\Program Files\Git\bin\bash.exe"
if not exist "%BASH%" set "BASH=C:\Program Files (x86)\Git\bin\bash.exe"
if not exist "%BASH%" set "BASH=%LOCALAPPDATA%\Programs\Git\bin\bash.exe"

if not exist "%BASH%" (
  echo.
  echo   x Git Bash nao encontrado.
  echo.
  echo     O painel precisa dele para rodar. Instale com:
  echo       winget install Git.Git
  echo.
  echo   Pressione uma tecla para fechar.
  pause >nul
  exit /b 1
)

"%BASH%" "%~dp0start.command"
