Feature: Running my show from the mod view

  Background:
    Given I am live
    And ModMina is "Trusted" in my mod view
    And ModMina opened my mod view

  @core @modview/mods-live-controls
  Scenario: A moderator looks after my alerts
    Given Kettle_Kat's follow alert is playing
    When ModMina presses "Skip" in my mod view
    Then on stream, "Alerts" isn't showing
    When ModMina presses "Pause" in my mod view
    Then alerts are paused
    When ModMina presses "Resume" in my mod view
    Then alerts are playing
    When ModMina presses "Replay" in my mod view
    Then Kettle_Kat's follow alert plays
    And Activity has:
      | line                                       |
      | ModMina replayed Follow alert · Kettle_Kat |
      | ModMina let alerts play again              |
      | ModMina paused alerts                      |
      | ModMina skipped the alert playing          |

  @core @modview/reading-counting-and-music @modview/many-counts-one-line
  Scenario: A moderator looks after reading aloud, a counter and the music
    Given the counter "Deaths" is at 12
    And music is playing
    And a message is being read aloud
    When ModMina presses "Skip now" in my mod view
    Then the reading stops
    When ModMina presses "Pause read aloud" in my mod view
    And Kettle_Kat cheers 100 bits with "hello"
    Then nothing is read aloud
    And ModMina can see "Resume read aloud" in my mod view
    When ModMina presses "Deaths +" 5 times in my mod view
    Then the counter "Deaths" is at 17
    When ModMina presses "Pause music" in my mod view
    Then the music is paused
    And Activity has these of ModMina's, and no more:
      | line                         |
      | ModMina paused the music     |
      | ModMina changed Deaths to 17 |
      | ModMina paused Read aloud    |
      | ModMina skipped the reading  |

  @core @modview/mod-moves-the-show-on
  Scenario: A moderator moves my running order on, but not into a part only I can start
    Given my show is on, with the parts:
      | part       | does                          |
      | Welcome    |                               |
      | Chatting   |                               |
      | Break      | switches to the scene "BRB"   |
      | Boss fight | runs a program on my computer |
    When ModMina presses "Next" in my mod view
    Then the show is in the part "Chatting"
    When ModMina presses "Next" in my mod view
    Then the show is in the part "Break"
    And the scene on air is "BRB"
    When ModMina presses "Next" in my mod view
    Then ModMina is told:
      | words                                                                                                                             |
      | The part "Boss fight" can only be started by the streamer: it runs a program on the streamer's computer, which is never for mods. |
    And the show is in the part "Break"
    And no program runs
    When the show moves on to the part "Boss fight"
    Then the show is in the part "Boss fight"

  @core @modview/panic-not-allowed @modview/undo-a-mods-panic
  Scenario: The panic button: only with my tick, and both of us can undo it
    Given "Panic button" is off for ModMina
    When something on ModMina's computer sends this anyway:
      | what                   | with |
      | Press the panic button |      |
    Then panic is off
    And ModMina is told:
      | words                                         |
      | The streamer hasn't given you "Panic button". |
    When I turn on "Panic button" for ModMina
    And ModMina does this in my mod view:
      | what                   | with |
      | Press the panic button |      |
    Then panic is on
    When ModMina does this in my mod view:
      | what                  | with |
      | Undo the panic button |      |
    Then panic is off
    And everything panic changed is put back
    When ModMina does this in my mod view:
      | what                   | with |
      | Press the panic button |      |
    And I undo "ModMina pressed the panic button"
    Then panic is off
    And everything panic changed is put back

  @journey @83/mod-holds-panic
  Scenario: A moderator sets off the panic button from her phone
    Given OBS is connected
    When ModMina holds "Hold for panic" in my mod view for "a second"
    Then panic is on
    And ModMina is told "Panic is on"
    And I can press "Undo" on "ModMina pressed the panic button"

  @screen @modview/panic-let-go-early @83/presses-while-page-changes @modview/words-kept-while-page-changes
  Scenario: Her page while chat is busy: presses, typing and a panic button let go too soon
    Given the counter "Deaths" is at 12
    When ModMina presses "Deaths: add one" 10 times while her page keeps changing
    Then ShowSteward is asked to "Add 1 to Deaths" 10 times
    When ModMina types "Boss night" in "Title"
    And Kettle_Kat says "hello" in chat
    Then on ModMina's page, "Title" says "Boss night"
    When ModMina presses "Save" in my mod view
    Then ShowSteward is asked to "Change the title", with:
      | what  | is         |
      | Title | Boss night |
    When ModMina holds "Hold for panic" in my mod view for "half a second"
    Then ModMina is told "Hold it for a second to press the panic button"
    And ShowSteward isn't asked to do anything

  @core @83/mixer-from-mod @modview/one-undo-for-a-slide @modview/only-sounds-on-air @modview/mod-mutes-my-microphone
  Scenario: A moderator changes what viewers hear, never what I hear
    Given the mixer is on
    And the mixer has:
      | sound      | volume |
      | Microphone | 80     |
      | Game       | 60     |
    And "Game" is at 85 in my headphones
    And viewers can't hear "Discord" in the scene on air
    Then ModMina can see "Microphone" in my mod view
    And ModMina can't see "Discord" in my mod view
    When ModMina slides "Game" down from 60 to 20 without letting go
    Then viewers can hear "Game" at 20
    And "Game" is at 85 in my headphones
    When I undo "ModMina set Game to 20% on stream"
    Then viewers can hear "Game" at 60
    When ModMina mutes "Microphone" in my mod view
    Then viewers can't hear "Microphone"
    And viewers can hear "Game" at 60
    When ModMina mutes "Game" in my mod view
    Then viewers can't hear "Game"
    And "Game" is at 85 in my headphones
    And I can press "Undo" on "ModMina muted Game on stream"

  @core @modview/mod-cannot-unmute-me @modview/unmuting-me-anyway @modview/unmuted-at-the-volume-it-had @modview/asked-already
  Scenario: Only I can make viewers hear me again
    Given the mixer is on
    And the mixer has:
      | sound      | volume |
      | Microphone | 80     |
    When ModMina slides "Microphone" down from 80 to 0 without letting go
    Then viewers can't hear "Microphone"
    When something on ModMina's computer sends this anyway:
      | what   | with       |
      | Unmute | Microphone |
    Then viewers can't hear "Microphone"
    And ModMina is told "Only MyChannel can unmute Microphone. Ask them to."
    When ModMina presses "Ask to unmute" in my mod view twice at once
    Then ModMina is told "MyChannel has been asked already."
    And I am asked "ModMina asks to unmute your microphone" once
    And viewers can't hear "Microphone"
    When I answer "Unmute it"
    Then viewers can hear "Microphone" at 80

  @core @modview/unmute-question-goes
  Scenario Outline: The question goes when it is no use any more
    Given the mixer is on
    And ModMina asked me to unmute "Microphone"
    When <what happens>
    Then I am not asked anything

    Examples:
      | what happens                       |
      | I unmute "Microphone" in the mixer |
      | I turn off the mixer               |
      | 16 minutes pass                    |

  @screen @modview/mute-button-asks-me @modview/music-has-one-slider
  Scenario: Her Live controls with my microphone muted, and with the mixer off
    Given the mixer is on
    And music is playing
    And "Microphone" is muted in the mixer
    Then ModMina can see one slider for the music, in "Mixer"
    When ModMina presses "Microphone" in my mod view
    Then ShowSteward is asked to "Ask to unmute", with:
      | what  | is         |
      | Sound | Microphone |
    And in my mod view, "Microphone" says "Asked"
    When I turn off the mixer
    Then ModMina can see one slider for the music, in "Music"
    And ModMina can't see "Mixer" in my mod view

  @screen @modview/answer-the-unmute-question
  Scenario: Answering a moderator who asks to unmute me
    Given the mixer is on
    And the dashboard is open
    When ModMina asks me to unmute "Microphone"
    Then the page says "ModMina asks to unmute your microphone"
    When I press "Not now"
    Then ShowSteward is asked to "Tell ModMina not now"
    And the page doesn't say "ModMina asks to unmute your microphone"
    When ModMina asks me to unmute "Microphone"
    And I press "Unmute it"
    Then ShowSteward is asked to "Unmute Microphone"
    And the page doesn't say "ModMina asks to unmute your microphone"
