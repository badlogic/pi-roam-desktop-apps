# On an iPhone's simulator

The tests use a browser that says it is an iPhone. What only an iPhone does (Add to Home Screen, storage of its own for
each app, full screen, the bars) is looked at here, on a Mac with Xcode. A Pi of the test's own is behind it.

1. A simulator of your own, and a certificate it trusts, as an app needs `https`:

   ```sh
   ID=$(xcrun simctl create pi-apps-test "iPhone 17"); xcrun simctl boot $ID
   mkdir -p scripts/iphone/build && cd scripts/iphone/build
   openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Pi Apps test" -keyout ca.key -out ca.pem
   openssl req -newkey rsa:2048 -nodes -subj /CN=localhost -keyout key.pem -out request.pem
   printf 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n' > names.txt
   openssl x509 -req -in request.pem -CA ca.pem -CAkey ca.key -CAcreateserial -days 30 -extfile names.txt -out cert.pem
   xcrun simctl keychain $ID add-root-cert ca.pem; cd ../../..
   ```

2. The Pi, left running in a terminal of its own:

   ```sh
   node --import @earendil-works/pi-roam/v1/testing/register scripts/iphone/pi.ts 8543 \
     scripts/iphone/build/key.pem scripts/iphone/build/cert.pem
   ```

3. An app, onto the home screen and opened; its list says `"opened":true`:

   ```sh
   xcrun simctl openurl $ID "$(curl -s 'http://127.0.0.1:8544/link?name=Cutter&thing=file')"
   scripts/iphone/steps.sh $ID scripts/iphone/steps/add.txt Cutter
   curl -s http://127.0.0.1:8544/apps
   ```

4. With it: `steps/use.txt` types, picks a file and asks for the microphone. `curl 'http://127.0.0.1:8544/remove?name=Cutter'`
   signs it out, `/delete` deletes the document (`thing=plan`), `/away?seconds=30` is a Pi that is off. End an app with
   `xcrun simctl terminate $ID com.apple.webapp` before `steps/open.txt` opens it again.
5. `xcrun simctl delete $ID` and `rm -r scripts/iphone/build`.

The pictures are in `scripts/iphone/build/shots`.
