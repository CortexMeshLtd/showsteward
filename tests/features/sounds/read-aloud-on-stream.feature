Feature: Messages are read aloud on stream

  Background:
    Given I am live
    And my overlay is open in OBS
    And I have the command "!tts", with:
      | what       | is              |
      | Read aloud | What they typed |

  @core @9k/tts-in-live-chat @sounds/tts-from-chat-to-obs @sounds/reads-after-the-alert @sounds/alerts-wait-for-reading
  Scenario: Readings and alerts take turns
    When Kettle_Kat says "!tts hello https://example.com chat" in chat
    Then viewers can hear "hello chat" read aloud
    And ShowSteward is reading "!tts" from Kettle_Kat
    When Rookwood follows me
    Then Rookwood's follow alert is waiting
    When what viewers hear finishes
    Then Rookwood's follow alert plays
    When SubSam says "!tts hello" in chat
    Then viewers can't hear "hello"
    When Rookwood's follow alert finishes
    Then viewers can hear "hello" read aloud

  @core @sounds/skip-a-reading @sounds/skip-step-plays-next
  Scenario: Skipping, from a rule or from my dashboard, goes on to the next reading
    Given I have the rule "Hush", with:
      | step                          |
      | Skip what is being read aloud |
    When these people chat:
      | who        | says        |
      | Kettle_Kat | !tts first  |
      | Rookwood   | !tts second |
    Then viewers can hear "first" read aloud
    When the rule "Hush" runs
    Then viewers can't hear "first"
    And viewers can hear "second" read aloud
    When I skip what is playing
    Then viewers hear nothing
    And nothing is waiting

  @core @9k/pause-and-resume-reading @sounds/paused-readings-wait @sounds/resumed-reads-again @sounds/pause-ends-with-restart
  Scenario: A pause stops the reading, keeps what waits, and starts again from the one I stopped
    When Kettle_Kat says "!tts hello" in chat
    And I pause Read aloud
    Then viewers hear nothing
    And these are waiting, in turn:
      | who        | what  |
      | Kettle_Kat | hello |
    When Rookwood says "!tts me too" in chat
    Then viewers hear nothing
    And these are waiting, in turn:
      | who        | what   |
      | Kettle_Kat | hello  |
      | Rookwood   | me too |
    When I let Read aloud go on
    Then viewers hear these, one after another:
      | what   |
      | hello  |
      | me too |
    When I pause Read aloud
    And ShowSteward restarts
    And SubSam says "!tts good evening" in chat
    Then viewers can hear "good evening" read aloud

  @core @9k/too-many-waiting @sounds/pause-loses-none
  Scenario: A reading too many is skipped and listed, but none is lost while I pause
    Given "Most waiting at once" is set to "3"
    When these people chat:
      | who        | says          |
      | Rookwood   | !tts one      |
      | Rookwood   | !tts two      |
      | Rookwood   | !tts three    |
      | Rookwood   | !tts four     |
      | Kettle_Kat | !tts one more |
    Then viewers hear these, one after another:
      | what  |
      | one   |
      | two   |
      | three |
      | four  |
    And Activity says "Didn't read !tts from Kettle_Kat: too many waiting"
    When I pause Read aloud
    And these people chat:
      | who        | says       |
      | Kettle_Kat | !tts one   |
      | Rookwood   | !tts two   |
      | SubSam     | !tts three |
      | VipVera    | !tts four  |
      | ModMina    | !tts five  |
    And I let Read aloud go on
    Then viewers hear these, one after another:
      | what  |
      | one   |
      | two   |
      | three |
      | four  |
      | five  |

  @core @sounds/voice-gone @sounds/no-voices @9k/test-in-obs
  Scenario: Another voice takes over when one has gone, until there are none
    Given my usual voice is "Stuart Bell"
    And the command "!tts" reads with the voice "Hazel"
    When I test Read aloud in OBS
    Then viewers can hear a sentence read in the voice "Stuart Bell"
    When the voice "Hazel" is taken off this PC
    And Kettle_Kat says "!tts hello" in chat
    Then viewers can hear a sentence read in the voice "Stuart Bell"
    And Read aloud has the warning "Hazel is gone, and !tts used it"
    When what viewers hear finishes
    And every voice is taken off this PC
    And Kettle_Kat says "!tts hello" in chat
    And 5 seconds pass
    Then Activity says "Didn't read !tts from Kettle_Kat: no voices"

  @screen @sounds/reading-strip
  Scenario: My dashboard says what is being read, and pauses, resumes and skips it
    Given ShowSteward is reading "!tts" from Kettle_Kat
    When I open the dashboard
    Then the Activity panel says "Reading aloud: !tts · Kettle_Kat"
    When I press "Pause" on "Reading aloud"
    Then I am told "Read aloud paused"
    And the Activity panel says "Read aloud is paused. Nothing is read until you resume it."
    When 2 messages wait to be read
    Then the Activity panel says "2 waiting"
    When I press "Resume" on "Read aloud is paused"
    And 3 seconds pass
    Then I am told "Read aloud resumed"
    And the Activity panel says "Reading aloud: !tts · Kettle_Kat"
    When I press "Skip" on "Reading aloud"
    Then I am told "Reading skipped"

  @by-hand @sounds/heard-in-obs-mixer @sounds/real-obs-mixer @to-build
  Scenario: I hear the reading in the real OBS, and the warnings follow it
    Given the real OBS is open with my overlay on air
    When I press "Test in OBS" on the Read aloud page
    Then I hear the sentence from OBS in my usual voice
    And my overlay moves in OBS's audio mixer
    When I mute my overlay in OBS's mixer, and then hide it with its eye
    Then the Read aloud page says each at once
    When I undo each in OBS
    Then its warning goes
