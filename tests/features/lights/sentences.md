# The sentences about lights, web requests and programs

Beside [the shared ones](../sentences.md), which come first. A step of a rule is a row of `I have the rule {string}, with:`, under the name Add a step gives it. `{service} is sent:` has exactly what was sent since the story last looked, so another light that changed would show.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my home network has:` | Given, When | `my home network has:` what, name, address, version. `Hue Bridge that can't be found` answers at its address, but not when ShowSteward looks for bridges | my Hue Bridge "Upstairs" is on my home network |
| `I look for my Hue Bridge` / `I look for my Home Assistant` | When | "Connect" on its card: it only starts to look. `I connect Philips Hue` is the whole of it, to the end | |
| `ShowSteward finds:` | Then | `ShowSteward finds:` name, address, version | ShowSteward finds my bridge there |
| `ShowSteward finds nothing` | Then | | no bridge is found |
| `the page counts down {int} seconds` | Then | `the page counts down 30 seconds`: from that number | |
| `I haven't read {string}` | Given | `I haven't read "About light effects"`: a note I have not pressed "OK" on | |
| `{service} has:` | Given | `Philips Hue has:` what, is. Connects it too | my bridge has the room "Office" with 4 lights |
| `I connect to {string}` | When | `I connect to "192.168.1.20"`: choose or type that address and press "Next" | I type its https address and press "Next" · I change its address to |
| `Signify's finder has been asked {int} time(s)` | Then | `Signify's finder has been asked 1 time` | Signify's online finder is not asked again |
| `I press the button on my bridge` | When | `I press the button on my bridge`: it lets somebody in for 30 seconds from then | |
| `I sign in to Home Assistant as {string}` | When | `I sign in to Home Assistant as "Sam"`: on its own page, in my browser | I finish in the browser |
| `ShowSteward waits for me to sign in to Home Assistant` | Given, Then | | is waiting for me to sign in, in my browser |
| `Home Assistant is connected as {string}` | Given, Then | `Home Assistant is connected as "Sam"` | I am signed in to Home Assistant |
| `my Home Assistant's address is {string}` | Given, Then | `my Home Assistant's address is "https://ha.local:8123"`: the one my rules use | my rules use Home Assistant at the new address |
| `my sign-in isn't sent to {string}` | Then | `my sign-in isn't sent to "https://ha.local:8123"` | no sign-in is sent to that address |
| `Home Assistant's own certificate is {string}` | Given, When | `Home Assistant's own certificate is "AB:12"`: its SHA-256 fingerprint; one this PC doesn't trust | something else answers there with another certificate |
| `I am shown the certificate {string}` | Then | `I am shown the certificate "AB:12"` | ShowSteward shows me its certificate |
| `my profile's Security tab in Home Assistant lists/doesn't list ShowSteward` | Then | | ShowSteward is no longer listed there |
| `Integrations has {service} as {string}` | Given, Then | `Integrations has Philips Hue as "Not answering"`: the state in words. As Given: `Not connected`, `Not answering`, `Signed out`, `Another bridge answers`, `Needs pairing again`, `Its certificate has changed` | ShowSteward has it as not answering · my bridge is unplugged |
| `{service} no longer accepts ShowSteward` | When | `Philips Hue no longer accepts ShowSteward`: I removed it in the Hue app, or on my profile's Security tab in Home Assistant | |
| `the lights in {string} are {string}` | Given, When, Then | `the lights in "Office" are "warm white"` | the office goes pink · is still blue |
| `the rule {string} needs a look` / `doesn't need a look` | Given, Then | `the rule "Home" needs a look` | the Automation page says "Step 1 needs a look" |
| `{string} answers {string}` | Given, When | `"https://board.example" answers "200 OK: 355 pounds"`. `nothing` for an address that never answers | the address answers |
| `{string} sends requests on to {string}` | Given | `"https://board.example" sends requests on to "http://192.168.1.1"` | |
| `{string} gets {int} request(s)` / `gets no request` | Then | `"http://192.168.1.1" gets no request`: since the story last looked | my router gets nothing · the request is sent once |
| `the program {string} is started with {string}` | Then | `the program "lights.exe" is started with "--times 5"` | |
| `the program {string} isn't started` | Then | `the program "lights.exe" isn't started` | |
| `I test the step {string} of {string}` | When | `I test the step "Web request" of "Board"`: its own "Test" | I press "Test" on the step |
| `the step {string} says:` | Then | `the step "Web request" says:` words | |
| `the step {string} says {string}` | Then | `the step "Run a program" says "Finished in"`: part of its line is enough | |
| `the program {string} is started in {string}` | Then | `the program "lights.exe" is started in "D:\Lights"`: the folder it starts in | |
| `my assistant changes the arguments/program of {string} to {string}` | When | `my assistant changes the program of "Lamp" to "calc.exe"`: of the program in that rule, and I allowed the save | |
| `I make the header {string} secret` | When | `I make the header "X-Board" secret` | |
| `the value of {string} is {string}` / `shows dots` | Then | `the value of "X-Board" is "Secret, ending …4f2a"`: a header's own box, by the header's name | "X-Board" says |
| `I type {string} as the value of {string}` | When | `I type "key4b1a" as the value of "X-Api-Key"` | |
| `the eye of {string} is a lock` | Then | the button beside a header's value, once it can't be read again | |
| `the rule {string} is saved without {string}` | Then | `the rule "Board" is saved without "key4b1a"`: nowhere in it | |
| `I export the rule {string} to the file {string}` | When | `I export the rule "Everything" to the file "rule.showsteward"` | |
| `the program {string} ends after {time}` / `ends with error code {int}` | When | `the program "lights.exe" ends after 2 seconds` | |
| `I test the step {string} of {string} with what they said` | When | the event the test uses is the chat message before it | the sample event is |
| `{string} is added in {service}` / `my rules can use {string}` | When / Then | `"Shelf" is added in Home Assistant`: a new room, light or scene | |
| `{service} is sent no more than {int} change a second for {string}` | Then | | |
| `{string} has a certificate of its own making` | Given | an address away from home | |
| `I look at the certificate of {string}` | When | `I look at the certificate of "https://ha.local:8123"`: on its page, by the button there or by typing the address | |
| `I am shown no certificate` | Then | | I am never offered to trust it |
| `{string} is {string}` | Given | `"https://new.example.com" is "another Home Assistant"`, or `"the same Home Assistant"` | |
| `my PC's clock is {int} years ahead` | When | | |
