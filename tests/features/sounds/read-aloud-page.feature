Feature: The Read aloud page sets up how messages are read out

  @screen @9k/nothing-reads-yet @9k/voice-groups @sounds/allow-blocked-terms
  Scenario: Nothing is read until I say so
    Given my overlay is open in OBS
    And Twitch has not let ShowSteward "Blocked terms"
    And the voice "Hazel" is on this PC
    When I open the Read aloud page
    Then "Read aloud" comes after "Sounds"
    And these say:
      | what                         | says                                                                               |
      | Where viewers hear it        | Your overlay is in OBS                                                             |
      | Used by                      | Nothing reads aloud yet. Add a "Read aloud" step to a command, a rule or an alert. |
      | Stuart Bell                  | English (UK)                                                                       |
      | Stuart Bell                  | Usual voice                                                                        |
      | Your voices                  | None yet. Make one from your own recording.                                        |
      | Blocked words are never read | Allow it on Twitch                                                                 |
    And the page says "Every voice runs on this computer. Nothing is sent anywhere to be read."
    And the page says "nothing is read until you do"
    And the voices on the page are:
      | group                  | voice       |
      | Comes with ShowSteward | Stuart Bell |
      | On this PC             | Hazel       |

  @screen @9k/test-a-voice @sounds/choose-usual-voice @9k/used-by-list @sounds/test-in-obs-said
  Scenario: I listen to the voices and choose my usual one
    Given my overlay is open in OBS
    And my usual voice is "Stuart Bell"
    And the voice "Hazel" is on this PC
    And I have the rule "Say it out loud", with:
      | step       | does          |
      | Read aloud | Their message |
    When I open the Read aloud page
    And I press "Test" on "Hazel"
    Then I hear "This is how I sound on your stream." in the voice "Hazel", here and not on stream
    And I can press "Stop"
    When what I hear finishes
    Then I can press "Test" on "Hazel"
    When I choose "Hazel English (UK)"
    Then only "Hazel" says "Usual voice"
    When I press "Test in OBS"
    Then I am told "Read on your overlay in OBS"
    And "Say it out loud" says "Rule"
    When I press "Say it out loud"
    Then the rule "Say it out loud" is open

  @screen @9k/settings-kept @sounds/most-waiting-to-be-read-refused
  Scenario: What I set is kept, and "Most waiting at once" takes only 1 to 50
    Given I am on the Read aloud page
    When I set "Read aloud volume" to "60%"
    And I set "Usual speed" to "1.25×"
    And I set "Cut long messages at" to "50 characters"
    And I set "Most waiting at once" to "3"
    And I go to another page and come back
    Then my settings are:
      | setting              | is            |
      | Read aloud volume    | 60%           |
      | Usual speed          | 1.25×         |
      | Cut long messages at | 50 characters |
      | Most waiting at once | 3             |
    When I set "Most waiting at once" to "0"
    Then I am told "Give a whole number from 1 to 50."
    When I set "Most waiting at once" to "51"
    Then I am told "Give a whole number from 1 to 50."
    When I set "Most waiting at once" to "99"
    Then I am told "Give a whole number from 1 to 50."
    And "Most waiting at once" is set to "3"

  @screen @sounds/voice-gone-said
  Scenario: The page says which voice has gone and what used it
    Given my usual voice is "Stuart Bell"
    And the command "!tts" reads with the voice "Hazel"
    And the voice "Hazel" is taken off this PC
    When I open the Read aloud page
    Then the page says:
      | words                                                                                             |
      | Hazel isn't on this computer any more                                                             |
      | One step used Hazel: !tts. It reads with your usual voice, Stuart Bell, until you choose another. |

  @screen @sounds/read-aloud-warnings
  Scenario Outline: The Read aloud page warns me: <title>
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | Break  |        |
    And the scene on air is "Gaming"
    When <what happens>
    And I open the Read aloud page
    Then the page says:
      | words   |
      | <title> |
    And I can press "<button>"

    Examples:
      | what happens                                                           | title                         | button             |
      | OBS closes                                                             | Viewers can't hear Read aloud | Put it back        |
      | the source "ShowSteward Overlay: Main" is muted in OBS                 | The overlay is muted in OBS   | Unmute it in OBS   |
      | the source "ShowSteward Overlay: Main" is muted in OBS                 | The overlay is muted in OBS   | Leave it muted     |
      | I switch to the scene "Break"                                          | No overlay in "Break"         | Give it a layout   |
      | I switch to the scene "Break"                                          | No overlay in "Break"         | Not for this scene |
      | the source "ShowSteward Overlay: Main" is hidden in the scene "Gaming" | Hidden in "Gaming"            | Not for this scene |

  @by-hand @9k/voices-sound-natural @sounds/voice-sounds-like-me @9k/microphone-access-off @to-build
  Scenario: The voices sound natural, and one from my real microphone sounds like me
    Given I turned off "Let desktop apps access your microphone" in Windows
    When I make my own voice, and press "Open microphone settings"
    Then Windows opens its Microphone page
    When I turn access back on, press "Try again" and choose my microphone
    Then the bar moves when I talk
    When I record the passage and make a voice from it
    Then the recording passes the three checks
    When I listen to Stuart Bell and to my own voice, at 1× and at 1.5×
    Then both are clear and natural, and mine sounds like me
    And OBS's mixer shows the reading at about the level of an alert sound

  @by-hand @9k/voices-on-a-mac @sounds/mac-microphone @to-build
  Scenario: Read aloud works with a Mac's own voices and microphone
    Given I am using ShowSteward on a Mac for the first time
    When I open the Read aloud page and test the voices in "On this PC"
    Then they are the Mac's own voices, and each reads the sentence
    When I make my own voice and choose the microphone
    Then the Mac asks whether ShowSteward may use it
    When I refuse, and press "Open microphone settings"
    Then the Mac's Microphone page opens
