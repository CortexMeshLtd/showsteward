Feature: Compact mode: a small strip in front of everything

  @core @2d/strip-size-and-place @2d/opens-as-strip-again
  Scenario: The dashboard becomes a strip in front of everything, and opens as one
    Given I have a main monitor and a second one
    And I left the dashboard at "my second monitor, 1400 by 900"
    When I open the dashboard
    And I choose "Compact" in the menu of "Layout"
    Then the compact strip is at "the top right corner of my second monitor, 560 by 250"
    When I close the compact strip
    And I open the dashboard
    Then the compact strip is at "the top right corner of my second monitor, 560 by 250"
    When I press "Back to full dashboard"
    Then the dashboard is at "my second monitor, 1400 by 900"

  @journey @2d/tray-opens-strip
  Scenario: The tray icon opens it as a strip
    Given no window is open
    When I press "Compact mode" on "the tray icon"
    Then the dashboard says "SHOWSTEWARD"
    And I can press "Back to full dashboard"

  @core @2d/move-strip-and-back @shell/strip-fits-its-screen
  Scenario: The strip and the full dashboard each keep their own place, and the strip is never out of reach
    Given I have a main monitor and a second one
    And I left the dashboard at "my main monitor, 1400 by 900"
    And I left the compact strip at "the bottom left corner of my second monitor, 700 by 400"
    And the compact strip is open
    When I press "Back to full dashboard"
    Then the dashboard is at "my main monitor, 1400 by 900"
    And the dashboard isn't in front of other windows
    When I choose "Compact" in the menu of "Layout"
    Then the compact strip is at "the bottom left corner of my second monitor, 700 by 400"
    When I press "Back to full dashboard"
    And I unplug "my second monitor"
    And I choose "Compact" in the menu of "Layout"
    Then the compact strip is at "the top right corner of my main monitor, 700 by 400"
    When I press "Back to full dashboard"
    And I plug in "my second monitor"
    And my second monitor is changed to "640 by 360"
    And I choose "Compact" in the menu of "Layout"
    Then the compact strip is wholly on my second monitor

  @screen @2d/strip-contents @2d/pause-from-strip @shell/strip-chat-is-whole
  Scenario: Everything at a glance while I am live, pausing alerts, and what goes with my stream
    Given my channel is an Affiliate
    And OBS is connected
    And 42 people are watching
    And I have been live for 1 hour
    When these people chat:
      | who           | says         | but                                       |
      | Kettle_Kat    | free coins   | AutoMod holds it                          |
      | Kettle_Kat    | imgur.com/a  | Caught by a chat filter                   |
      | OtherStreamer | hi from here | it is in shared chat, which I have hidden |
      | Rookwood      | hello        |                                           |
      | SubSam        | evening      |                                           |
    And I open the compact strip
    And Twitch plans an ad break of 60 seconds in 9 minutes
    Then the compact strip has, from its top:
      | what                                           |
      | how long I've been live                        |
      | 42 viewers                                     |
      | OBS, in green                                  |
      | next ad in 9:00                                |
      | Pause alerts                                   |
      | Panic                                          |
      | Shared chat started. OtherStreamer joined you. |
      | Rookwood: hello                                |
      | SubSam: evening                                |
      | the message box                                |
      | Chat                                           |
      | the music                                      |
    When 5 seconds pass
    Then the compact strip says how long I've been live
    When I press "Pause alerts"
    Then alerts are paused
    When I press "Pause alerts"
    Then alerts are playing
    When my stream ends
    Then the compact strip says "Offline"
    And the compact strip doesn't say "viewers"
    And the compact strip doesn't say "Next ad"

  @screen @shell/strip-left-out-parts
  Scenario: The strip leaves out what there is nothing to say about
    Given I am live
    And my channel isn't an Affiliate
    When I open the compact strip
    Then the compact strip says "No chat yet."
    And the compact strip doesn't say "Next ad"
    And the compact strip doesn't say "Offline"
    When I press "Back to full dashboard"
    And I press "Test" on "Activity"
    And I turn on "Test mode"
    And I press the key "Esc"
    And I press "Edit layout"
    And I press "Compact"
    Then the compact strip says "Test mode is on. Alerts and commands play, but nothing is sent to Twitch."

  @screen @shell/strip-warnings
  Scenario: The strip says when nothing shows on stream
    Given my connections are:
      | what                                      | is        |
      | the overlay in "Gaming", the scene on air | taken out |
    When I open the compact strip
    Then the compact strip says "No overlay"

  @screen @shell/chat-from-the-strip @shell/strip-message-not-sent
  Scenario: Chatting from the strip
    Given I am signed in to Twitch
    When I open the compact strip
    And I type "back in a minute" in "Send a message"
    And I press "Chat"
    Then ShowSteward is asked to "Send a message", with:
      | what    | is               |
      | Message | back in a minute |
    And ShowSteward is asked only once to "Send a message"
    And "Send a message" is empty
    When I type "/timeout Rookwood" in "Send a message"
    And I press the key "Enter"
    Then the compact strip says "Chat commands such as /timeout work in the full dashboard's chat. Press Back to full dashboard to use them."
    And "Send a message" has the words "/timeout Rookwood"
    And ShowSteward isn't asked to do anything
    When ShowSteward's background service takes in what it is asked, and doesn't answer
    And I type "hello" in "Send a message"
    And I press "Chat"
    And 10 seconds pass
    Then the compact strip says "Your message was not sent because ShowSteward's background service did not answer. Try again."
    And "Send a message" has the words "hello"

  @screen @shell/strip-cannot-chat @shell/chatters-signed-out
  Scenario: Not signed in to Twitch, the strip and the Chatters icon say so
    Given every icon is in the bar
    And I am not signed in to Twitch
    When I press the "Chatters" icon
    Then the Chatters panel says "Connect Twitch to see who is in chat"
    When I open the compact strip
    Then I can't type in "Send a message"
    And the compact strip says "Connect your Twitch account on the Twitch page in the Studio to send chat messages."
    And the page has none of these:
      | button  |
      | Offline |
      | viewers |

  @screen @2d/counter-in-strip
  Scenario: Counters at the foot of the strip, and leaving one out
    Given I have these counters:
      | name   | value | lowest |
      | Deaths | 3     | 0      |
      | Wins   | 0     | 0      |
    And the Counters panel is on my dashboard
    When I open the compact strip
    And I point at "Deaths"
    And I press "Add 1 to Deaths"
    Then "Deaths" says "4"
    And "Deaths" is beside "No music yet"
    When I point at "Wins"
    Then I can't press "Take 1 away from Wins"
    And I can press "Add 1 to Wins"
    When I press "Back to full dashboard"
    And I choose "Show in compact mode" in the menu of "Deaths"
    Then the Counters panel says "Deaths"
    When I press "Edit layout"
    And I press "Compact"
    Then the page has none of these:
      | button |
      | Deaths |

  @screen @shell/more-counters-than-fit @shell/taller-strip-has-rows
  Scenario: More counters than fit, and a taller strip
    Given I have 8 counters
    When I open the compact strip
    Then 3 counters fit in the compact strip
    When I press "5 more"
    Then the list "More counters" has:
      | counter   | value |
      | Counter 4 | 0     |
      | Counter 5 | 0     |
      | Counter 6 | 0     |
      | Counter 7 | 0     |
      | Counter 8 | 0     |
    When I press the key "Esc"
    And I make the compact strip taller
    Then the list "Counters" has 8 rows
    And I can press "Add 1 to Counter 8"
    And the compact strip shows at least 3 lines of chat

  @by-hand @to-build @2d/chat-from-strip
  Scenario: Chatting from the strip on a real stream
    Given I am live on my real channel
    When I type a message in the strip and press Enter
    Then it shows in my Twitch chat, and at the bottom of the strip
