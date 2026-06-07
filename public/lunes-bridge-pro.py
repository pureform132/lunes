import os, psutil, time, subprocess
import pyautogui, pyperclip, webbrowser
import base64
from io import BytesIO
from flask import Flask, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
CORS(app)
pyautogui.FAILSAFE = False

# 1. TELEMETRÍA (Estado Vital)
@app.route('/estado', methods=['GET'])
def estado():
    bat = psutil.sensors_battery()
    return jsonify({
        "cpu": psutil.cpu_percent(),
        "ram": psutil.virtual_memory().percent,
        "disco": psutil.disk_usage('/').percent,
        "bateria": bat.percent if bat else "N/A",
        "enchufado": bat.power_plugged if bat else False
    })

# 2. PERIFÉRICOS (Teclado y Mouse)
@app.route('/perifericos', methods=['POST'])
def perifericos():
    data = request.json
    accion, valor = data.get('accion'), data.get('valor')
    
    if accion == 'escribir': pyautogui.write(valor, interval=0.02)
    elif accion == 'tecla': pyautogui.press(valor)
    elif accion == 'atajo': pyautogui.hotkey(*valor.split('+'))
    elif accion == 'click': pyautogui.click()
    elif accion == 'click_pos': pyautogui.click(x=valor.get('x'), y=valor.get('y'))
    elif accion == 'mover': pyautogui.moveTo(valor.get('x'), valor.get('y'), duration=0.5)
    elif accion == 'scroll': pyautogui.scroll(valor)
    return jsonify({"status": "Ejecutado", "accion": accion})

# 3. SISTEMA Y ENERGÍA
@app.route('/sistema', methods=['POST'])
def sistema():
    comando = request.json.get('comando').lower()
    
    if comando == 'bloquear': os.system("rundll32.exe user32.dll,LockWorkStation")
    elif comando == 'apagar': os.system("shutdown /s /t 0")
    elif comando == 'reiniciar': os.system("shutdown /r /t 0")
    elif comando == 'volumen_subir': pyautogui.press('volumeup', presses=5)
    elif comando == 'volumen_bajar': pyautogui.press('volumedown', presses=5)
    elif comando == 'mutear': pyautogui.press('volumemute')
    return jsonify({"status": "Protocolo de sistema iniciado", "comando": comando})

# 4. APLICACIONES Y RED
@app.route('/software', methods=['POST'])
def software():
    data = request.json
    accion, target = data.get('accion'), data.get('target')
    
    if accion == 'abrir_url': webbrowser.open(target)
    elif accion == 'abrir_app': 
        try: os.startfile(target)
        except: 
            pyautogui.press('win')
            time.sleep(0.5)
            pyautogui.write(target)
            time.sleep(0.5)
            pyautogui.press('enter')
    elif accion == 'cerrar_app':
        for proc in psutil.process_iter(['name']):
            if target.lower() in proc.info['name'].lower(): proc.kill()
    return jsonify({"status": "Operación de software completada"})

# 5. DATOS Y MEMORIA RAM
@app.route('/memoria', methods=['POST', 'GET'])
def memoria():
    if request.method == 'GET':
        return jsonify({"portapapeles": pyperclip.paste()})
    elif request.method == 'POST':
        pyperclip.copy(request.json.get('texto'))
        return jsonify({"status": "Portapapeles sobreescrito"})

# 6. TERMINAL (Ejecución de scripts/comandos completos como Claude Code)
@app.route('/terminal', methods=['POST'])
def terminal():
    comando = request.json.get('comando')
    try:
        resultado = subprocess.run(comando, shell=True, capture_output=True, text=True, timeout=120)
        return jsonify({
            "stdout": resultado.stdout,
            "stderr": resultado.stderr,
            "codigo_salida": resultado.returncode
        })
    except subprocess.TimeoutExpired:
        return jsonify({"error": "Tiempo de espera agotado (120s)"}), 408
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# 7. ARCHIVOS (Lectura/Escritura - Modo Desarrollador)
@app.route('/archivo', methods=['POST'])
def archivo():
    data = request.json
    accion, ruta, contenido = data.get('accion'), data.get('ruta'), data.get('contenido')
    
    try:
        if accion == 'leer':
            with open(ruta, 'r', encoding='utf-8') as f:
                return jsonify({"contenido": f.read()})
        elif accion == 'escribir':
            with open(ruta, 'w', encoding='utf-8') as f:
                f.write(contenido)
            return jsonify({"status": "Archivo escrito exitosamente"})
        else:
            return jsonify({"error": "Acción no válida"}), 400
    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    print(">>> NÚCLEO INICIADO: LUNES PRO BRIDGE (MODO CLAUDE CODE) <<<")
    app.run(host='0.0.0.0', port=5000, threaded=True)
