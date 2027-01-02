Feature: Pressing buttons on the web deck

  @core @9n/pause-and-run-ad @decks/late-toggle-never-turns-back
  Scenario: Pausing alerts from my phone, and a press that comes late
    Given my phone is paired
    And alerts are playing
    When I press "Pause alerts" on my phone
    Then alerts are paused
    And on my phone, "Pause alerts" is "lit"
    When I press "Pause alerts" on my phone
    Then alerts are playing
    And on my phone, "Pause alerts" is "plain"
    When I pause alerts on the dashboard
    But my phone doesn't know it yet
    And I press "Pause alerts" on my phone
    Then alerts are paused

  @core @decks/ad-never-without-asking @decks/a-button-that-changed @decks/only-the-buttons-on-its-deck @decks/button-for-something-deleted
  Scenario: Presses that do nothing: an ad without my yes, a button that has changed, one that isn't there, and one for something deleted
    Given I am live
    And my phone's deck has the buttons:
      | button     |
      | Run ad 90s |
      | Run !hype  |
    When "Run ad 90s" is pressed on my phone without my yes
    Then my phone is told '"Run ad 90s" asks before it runs.'
    And no ad runs
    When my phone still shows "Skip this alert" in the place of "Run ad 90s", and I press it
    Then my phone is told "The deck has changed. Look at it, then press again."
    And no alert is skipped
    And no ad runs
    When something on my phone asks to "Start recording"
    Then my phone is told "A paired device presses the buttons on its deck, and nothing else."
    And OBS isn't recording
    When I delete the command "!hype"
    And I press "Run !hype" on my phone
    Then my phone is told "That command has been deleted. Choose another."
    And nothing is said in chat

  @core @decks/button-follows-a-new-name
  Scenario: A button says the new name of what it is for, and keeps words of my own
    Given I have the playlist "Chill"
    And my phone's deck has the buttons:
      | button                 | label       |
      | Play a playlist: Chill |             |
      | Play a playlist: Chill | Quiet songs |
    When I rename the playlist "Chill" to "Evenings"
    Then the "phone" layout has "Evenings"
    And the "phone" layout has "Quiet songs"
    And the "phone" layout has no "Chill"

  @core @decks/clip-answers-at-once @decks/clip-refused-while-not-live
  Scenario: A clip and a replay are answered at once, and a clip only works while I am live
    Given I am live
    And my phone's deck has the buttons:
      | button         |
      | Make a clip    |
      | Instant replay |
    And OBS's replay buffer is on
    And my overlay is open in OBS
    When I press "Make a clip" on my phone
    Then my phone is told "Clip asked for"
    And Activity doesn't say "Made a clip"
    When Twitch has the clip "https://clips.twitch.tv/Cosy" ready
    Then Activity says "Made a clip: https://clips.twitch.tv/Cosy · from a deck button"
    When I press "Instant replay" on my phone
    Then my phone is told "Replay asked for"
    When the replay ends
    Then Activity says 'Replay played on stream · from "A deck button"'
    When my stream ends
    And I press "Make a clip" on my phone
    Then my phone is told "Clips work only while the stream is live."
    And no clip is made

  @screen @decks/alerts-held-by-panic
  Scenario: Alerts that panic holds say so on my phone
    Given my web deck is open on my phone
    When I set off panic
    Then "Pause alerts" says "Held"
    When I undo panic
    Then "Pause alerts" doesn't say "Held"

  @screen @decks/ad-asks-on-the-phone @decks/no-answer-yet
  Scenario: The phone asks before an ad, and says when no answer has come
    Given my web deck is open on my phone
    When I press "Run ad 90s"
    Then I am asked "Run a 90 second ad now?"
    When I answer "Cancel"
    Then ShowSteward isn't asked to do anything
    When I press "Run ad 90s"
    And I answer "Run ad"
    Then ShowSteward is asked to "Run an ad", with:
      | what    | is |
      | Seconds | 90 |
    When I press "Skip this alert"
    But ShowSteward doesn't answer the page
    Then the page says "No answer yet"
    And the page says "ShowSteward has not answered yet. It may still happen, so look before you press again."

  @screen @decks/words-on-a-pressed-button
  Scenario Outline: Each button has its own words
    Given my phone's deck has the buttons:
      | button   |
      | <button> |
    And my web deck is open on my phone
    When I press "<button>"
    Then "<button>" says "<while waiting>"
    When ShowSteward says it is done
    Then "<button>" says "<after>"

    Examples:
      | button            | while waiting | after      |
      | Hide a widget     | Sending…      | Hidden     |
      | Show a widget     | Sending…      | Shown      |
      | Pause alerts      | Sending…      | Paused     |
      | Play alerts again | Sending…      | Playing    |
      | Add 1 to Deaths   | Adding…       | Added      |
      | Next track        | Skipping…     | Next track |
      | Make a clip       | Saving…       | Asked for  |
      | Instant replay    | Saving…       | Asked for  |

  @core @decks/hold-music-down-on-a-phone
  Scenario Outline: Holding the music down never gets stuck
    Given my phone's deck has the buttons:
      | button              |
      | Hold to lower music |
    And "Lower it by" is set to "60%"
    And the music is at 50
    When I hold down "Hold to lower music" on my phone
    Then the music is at 20
    When <what happens>
    Then the music is at 50

    Examples:
      | what happens                                     |
      | I let go of "Hold to lower music" on my phone    |
      | my PC hears nothing from my phone for 30 seconds |
      | I revoke "iPhone · Safari"                       |
      | 10 minutes pass                                  |
      | I close the deck on my phone                     |

  @core @decks/stream-slider-on-a-phone @decks/scene-from-a-phone
  Scenario: Both volumes and the scene from my phone
    Given my phone is paired
    And OBS has the scenes:
      | scene  |
      | Gaming |
      | BRB    |
    And the scene on air is "Gaming"
    And the music is at 50
    And the music is at 60 in my headphones
    When I drag "Stream" to 30 on my phone
    Then the music is at 30
    And the music is at 60 in my headphones
    When I drag "Listen" to 40 on my phone
    Then the music is at 30
    And the music is at 40 in my headphones
    When I press "BRB" on my phone
    Then the scene on air is "BRB"
    And on every deck, only "BRB" says "Live now"

  @core @decks/counting-from-a-phone @decks/no-moderation-from-a-deck
  Scenario: Counting from my phone, and a tablet for somebody who may not moderate
    Given my phone's deck has the buttons:
      | button          | label    |
      | Add 1 to Deaths | Deaths + |
    And my tablet is paired
    And my overlay is open in OBS
    And the counter "Deaths" is at 12
    When I press "Deaths +" on my phone
    Then the counter "Deaths" is at 13
    And on my phone, "Deaths +" says "13"
    And on stream, "Deaths" says "13"
    When I turn off "Moderation keys" for "my tablet"
    And I press "Shield mode on or off" on my tablet
    And I press "Slow mode on or off" on my tablet
    And I hold down the panic key on my tablet
    Then in my chat, "Shield mode" is off
    And in my chat, "Slow mode" is off
    And panic is off
    When I press "Pause alerts" on my tablet
    Then alerts are paused

  @screen @decks/music-page-on-a-phone @decks/obs-page-without-obs
  Scenario: The phone's pages for music and scenes, with OBS closed and then open
    Given "Night Drive" is playing
    And OBS has the scenes:
      | scene  |
      | Gaming |
    And OBS is closed
    And my web deck is open on my phone
    When I swipe to "Music"
    Then the page says "Night Drive"
    And the page says how far through it is
    And "Stream" is in view
    And "Listen" is in view
    When I drag "Stream" to 30 on my phone
    Then "Stream" is set to "30%"
    When 5 seconds pass
    Then "Stream" is set to "30%"
    When I swipe to "Scenes"
    Then the page says "OBS is not connected"
    When OBS opens
    Then "Gaming" is in view

  @screen @9n/tablet-and-music-page
  Scenario Outline: Which deck a screen gets, and whether chat is beside it
    When I open my web deck on "<screen>"
    Then the page shows the buttons of the "<layout>" layout
    And the strip with chat and events is "<strip>"

    Examples:
      | screen                                          | layout | strip       |
      | a phone                                         | phone  | not there   |
      | a phone on its side                             | phone  | not there   |
      | a tablet on its side                            | tablet | at the side |
      | a tablet held upright                           | tablet | not there   |
      | a computer's browser window as wide as a tablet | tablet | at the side |

  @core @decks/caught-message-not-on-a-deck
  Scenario: A message my filters caught never reaches a deck
    Given my tablet is paired
    And my chat filters stop the word "badword"
    When Kettle_Kat says "badword" in chat
    And Rookwood says "hello" in chat
    Then my tablet gets only Rookwood's message

  @screen @decks/chat-strip-read-only
  Scenario: The chat strip is only for reading
    Given my web deck is open on my tablet
    When Kettle_Kat says "hello" in chat
    Then the page says "hello"
    And the page has no "Kettle_Kat: message menu"
    And the page has no "Send a chat message"

  @core @74/widget-key-on-phone @decks/widget-put-back-after-a-time @decks/widget-in-one-layout-only
  Scenario: A widget's buttons on my phone: switching it, hiding it for a while, and in one layout only
    Given my overlay is open in OBS
    And "Chat" is in the layouts "Main" and "Be right back"
    And my phone's deck has the buttons:
      | button              | label                    | In                       | Each press                           | Then                          |
      | Show or hide "Chat" | Chat                     | Every layout that has it | Switches it: shows it, then hides it | It stays as it is left        |
      | Show or hide "Chat" | Hide Chat for 30 seconds | Every layout that has it | Hides it                             | Puts it back after 30 seconds |
      | Show or hide "Chat" | Chat in Be right back    | Only Be right back       | Switches it: shows it, then hides it | It stays as it is left        |
    When I press "Chat" on my phone
    Then on stream, "Chat" isn't showing
    And on my phone, "Chat" is "plain"
    And on my phone, "Chat" says "Hidden"
    When I press "Chat" on my phone
    Then on stream, "Chat" is showing
    And on my phone, "Chat" is "lit"
    And on my phone, "Chat" says "Showing"
    When I press "Hide Chat for 30 seconds" on my phone
    Then on stream, "Chat" isn't showing
    When 30 seconds pass
    Then on stream, "Chat" is showing
    When I press "Chat in Be right back" on my phone
    Then "Chat" is hidden in the layout "Be right back"
    And "Chat" isn't hidden in the layout "Main"

  @core @74/whole-overlay-key @decks/overlay-key-hidden-by-panic
  Scenario: The whole overlay's button on my phone, and panic
    Given my phone's deck has the buttons:
      | button                         | label   |
      | Hide or show the whole overlay | Overlay |
    And I have the widget "Chat"
    And my overlay is open in OBS
    When I press "Overlay" on my phone
    Then nothing shows on stream
    And on my phone, "Overlay" is "lit"
    And on my phone, "Overlay" says "Hidden"
    When I press "Overlay" on my phone
    Then on stream, "Chat" is showing
    And on my phone, "Overlay" is "plain"
    When I set off panic
    Then on my phone, "Overlay" is "lit"
    And on my phone, "Overlay" says "Hidden by panic"
