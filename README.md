# Universal Controller Tester PRO

Aplicativo em português para conferir controles no Windows, com visual neon roxo e azul. A versão desta publicação inclui o código-fonte, testes automatizados e um executável x64 para download na área **Releases**.

## Baixar e abrir no Windows

1. Baixe diretamente o [EXE standalone](https://github.com/OPresenTinho/Universal-Controller-Tester-PRO/releases/download/v1.0.0/Universal.Controller.Tester.PRO.exe) ou o [pacote ZIP x64](https://github.com/OPresenTinho/Universal-Controller-Tester-PRO/releases/download/v1.0.0/Universal-Controller-Tester-PRO-Windows-x64.zip).
2. O Windows é x64 e precisa ter Microsoft Edge ou Google Chrome instalado. O executável abre o app em uma janela dedicada e extrai os arquivos necessários no perfil local.
3. Conecte o controle por USB ou Bluetooth, escolha **Controle físico** no app e pressione um botão.

O executável desta versão não tem assinatura digital. A vibração depende do controle, do driver e do suporte do navegador.

## Recursos

- Detecção de controles pela Gamepad API e simulador por teclado.
- Mapa ao vivo de botões, eixos e gatilhos.
- Calibração que mostra drift e jitter; deadzone visual e teste de circularidade.
- Vibração quando o controle, o driver e o navegador permitem.
- Medidor de resposta visual com cinco tentativas, média, mediana e melhor resultado.
- Idade da amostra da Gamepad API até a leitura do app, quando o navegador fornece um timestamp utilizável.
- Métricas de atualização da API separadas da latência física.
- Relatório CSV.

### Teclas do simulador

WASD move o analógico esquerdo; as setas movem o analógico direito/direcional; J/K/U/I acionam os botões de face; 1/2 os ombros; Q/E os gatilhos; C/V os cliques dos analógicos; Enter/Backspace o botão de menu; H o botão central.

## O que os medidores significam

- **Resposta visual (ms):** tempo entre o estímulo mostrado na tela e o app detectar o botão. Inclui reação humana, tela e navegador. Não isola a latência do controle.
- **Idade da amostra API→app:** diferença calculada a partir do timestamp informado pela Gamepad API, se disponível. Não mede quando o contato físico aconteceu nem quando o pacote de rádio chegou ao PC.
- **Atualizações por segundo:** frequência observada pelo app/API durante a janela de medição. Não deve ser interpretada como polling rate físico do controle.
- **Deadzone:** altera apenas a visualização/processamento neste app; não grava configuração no controle ou firmware.

O app não inventa uma medição sem timestamp válido. Para medir a latência física sem fio com referência precisa, é necessário instrumentar o instante físico do botão com sensor, câmera de alta velocidade ou equipamento equivalente.

## Simular e executar os testes

Para abrir o app sem controle, use o botão **Simulador** ou os atalhos de teclado acima. A simulação verifica a interface e o mapeamento, mas não substitui testes com hardware real.

Com Node.js instalado, execute os testes automatizados na pasta do projeto:

```sh
node --test controller-core.test.js
```

Os 12 testes cobrem deadzone, drift/jitter, circularidade, mapeamento padrão e genérico, simulador, métricas de timestamp, limites do delay, estrutura do app e ícone. Eles não validam drivers ou latência de um controle físico.

## Privacidade e limitações

O código da interface funciona localmente e não contém chamadas a serviços de rede. Os dados lidos do controle ficam no dispositivo. A compatibilidade física varia conforme navegador, driver e modelo do controle. Não foi feita validação com hardware físico nesta publicação.

