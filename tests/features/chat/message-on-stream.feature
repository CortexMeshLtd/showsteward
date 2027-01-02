Feature: Showing a chat message on stream

  Background:
    Given I am signed in to Twitch
    And these people chatted:
      | who        | says                |
      | Rookwood   | server opens at 8   |
      | Kettle_Kat | the bridge is done  |

  @core @6b/show-message-on-stream
  Scenario Outline: The first time, ShowSteward finds a place for it
    Given I have the layout "Main", with:
      | widget   |
      | <widget> |
    When I press "Show on stream" on Kettle_Kat's message
    Then viewers see "the bridge is done"
    And above my chat, "On stream" has:
      | what  | is                 |
      | From  | Kettle_Kat         |
      | Says  | the bridge is done |
      | Where | <where>            |
    And on the overlay, the chat highlight is "<where>"

    Examples:
      | widget    | where           |
      | Chat      | above your chat |
      | Countdown | bottom left     |

  @core @chat/on-stream-one-at-a-time @chat/nothing-on-stream-after-restart
  Scenario: One message at a time, until I hide it, its writer is timed out or ShowSteward restarts
    Given my overlay is open in OBS
    When I press "Show on stream" on Kettle_Kat's message
    And I press "Show on stream" on Rookwood's message
    Then viewers see "server opens at 8"
    And viewers don't see "the bridge is done"
    When I press "Hide"
    Then viewers don't see "server opens at 8"
    And above my chat, "On stream" isn't showing
    When I press "Show on stream" on Kettle_Kat's message
    And ModMina chooses "Timeout 10m" for Kettle_Kat on Twitch
    Then viewers don't see "the bridge is done"
    When I press "Show on stream" on Rookwood's message
    Then viewers see "server opens at 8"
    When ShowSteward restarts
    Then viewers don't see "server opens at 8"

  @core @chat/on-stream-goes-with-the-message @chat/pin-goes-by-itself
  Scenario Outline: A message that goes from chat leaves the stream at once, and its pin goes too
    Given my overlay is open in OBS
    When I press "Pin message" on Kettle_Kat's message
    And I press "Show on stream" on Kettle_Kat's message
    Then viewers see "the bridge is done"
    And above my chat, "Pinned message" is showing
    When ModMina chooses "<choice>" for Kettle_Kat on Twitch
    Then viewers don't see "the bridge is done"
    And above my chat, "On stream" isn't showing
    And above my chat, "Pinned message" isn't showing

    Examples:
      | choice         |
      | Delete message |
      | Ban            |
      | Clear chat     |

  @core @chat/on-stream-hides-by-itself @chat/new-time-counts-from-now
  Scenario: It can hide by itself, and a new time counts from when I set it
    Given my overlay is open in OBS
    And "Hide by itself" is set to "60"
    When I press "Show on stream" on Kettle_Kat's message
    And 59 seconds pass
    Then viewers see "the bridge is done"
    When 1 second passes
    Then viewers don't see "the bridge is done"
    And above my chat, "On stream" isn't showing
    When I press "Show on stream" on Kettle_Kat's message
    And 50 seconds pass
    And I set "Hide by itself" to "30"
    And 29 seconds pass
    Then viewers see "the bridge is done"
    When 1 second passes
    Then viewers don't see "the bridge is done"

  @core @chat/on-stream-refused
  Scenario Outline: A message that can't be shown now does not turn up later
    Given I have the layout "Gameplay", with:
      | widget         |
      | Chat           |
      | Chat highlight |
    And OBS has the scenes:
      | scene    | layout   |
      | Gameplay | Gameplay |
      | BRB      |          |
    And the scene on air is "Gameplay"
    When <this happens>
    And I press "Show on stream" on Kettle_Kat's message
    Then I am told '<told>'
    When <I put it right>
    Then viewers don't see "the bridge is done"

    Examples:
      | this happens                 | I put it right                                 | told                                                                                                                                                           |
      | I turn off "Chat highlight"  | I turn on "Chat highlight"                     | The Gameplay layout is on stream now and hides the chat highlight. Show it in Overlay layouts, then try again.                                                 |
      | a rule hides my overlay      | I press "Show it"                              | The overlay is hidden, so nothing on it can be seen or heard. Show it again in Overlay layouts, then try again.                                                |
      | I switch to the scene "BRB"  | I give the scene "BRB" the layout "Gameplay"   | "BRB" is on stream now and has no overlay, so nothing on it can be seen or heard. Give it a layout in Overlay layouts, or change scene in OBS, then try again. |

  @core @chat/deleted-not-shown-on-stream
  Scenario: A deleted message can't be shown
    Given my overlay is open in OBS
    When ModMina chooses "Delete message" for Kettle_Kat on Twitch
    And I press "Show on stream" on Kettle_Kat's message
    Then I am told "That message was deleted."
    And nothing shows on stream

  @core @chat/put-back-in-obs
  Scenario: Putting my layout back in OBS brings the message back
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
    When I press "Show on stream" on Kettle_Kat's message
    And I take "ShowSteward Overlay: Main" out of the scene "Gameplay" in OBS
    Then viewers don't see "the bridge is done"
    When I press "Put it back"
    Then OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
    And viewers see "the bridge is done"

  @core @6b/rule-shows-message @chat/test-message-hidden
  Scenario: A rule that shows a message, tested and live
    Given my overlay is open in OBS
    And I have the rule "Quote me", with:
      | what        | is                             |
      | Starts when | Someone says "!quoteme"        |
      | Step        | Show a chat message on stream  |
    When I test the rule "Quote me", with "the bridge is finally done"
    Then I am told "Test run: shown on the overlay, marked as a test"
    And viewers see "the bridge is finally done"
    And viewers see "Test"
    And above my chat, "On stream" has:
      | what | is                                   |
      | Says | !quoteme the bridge is finally done  |
      | Test | yes                                  |
    When I press "Hide"
    Then viewers don't see "the bridge is finally done"
    When Kettle_Kat says "!quoteme I love this" in chat
    Then viewers see "!quoteme I love this"
    And viewers don't see "Test"

  @screen @chat/where-the-highlight-went @chat/not-in-obs
  Scenario: The Chat panel says where it went, and when viewers can't see it
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      |        |
    And the scene on air is "Gameplay"
    And I have the widget "Chat"
    And I have the dashboard open
    When I press "Show on stream" on Kettle_Kat's message
    Then I am told "Showing on stream, above your chat"
    And I can press "Move it in Overlay layouts"
    And the Chat panel says "Stays until you hide it"
    And I can press "Hide"
    When I take "ShowSteward Overlay: Main" out of the scene "Gameplay" in OBS
    Then the Chat panel says:
      | words                                                                |
      | Not on stream: this scene has no overlay                             |
      | "Gameplay" has no layout's source in OBS, so viewers can't see it.   |
    And I can press "Put it back"
    When I switch to the scene "BRB"
    Then the Chat panel says:
      | words                                                           |
      | Not on stream: this scene has no overlay                        |
      | "BRB" has no layout's source in OBS, so viewers can't see it.   |
    And I can press "Give it a layout"

  @screen @chat/refused-offers-a-layout
  Scenario: Refused because the scene has no overlay, it offers one
    Given OBS has the scenes:
      | scene | layout |
      | BRB   |        |
    And I have the dashboard open
    When I press "Show on stream" on Kettle_Kat's message
    Then I am told "Couldn't show it"
    And I am told '"BRB" is on stream now and has no overlay, so nothing on it can be seen or heard. Give it a layout in Overlay layouts, or change scene in OBS, then try again.'
    And on each of these I can press:
      | on               | buttons          |
      | Couldn't show it | Give it a layout |

  @screen @chat/time-left-on-stream
  Scenario: The bar counts down when it hides by itself
    Given "Hide by itself" is set to "60"
    And I have the dashboard open
    When I press "Show on stream" on Kettle_Kat's message
    And 36 seconds pass
    Then the Chat panel says "Hides in 0:24"

  @screen @chat/test-on-stream-says-so
  Scenario: A test on stream is called a test
    Given I have the rule "Quote me", with:
      | what        | is                            |
      | Starts when | Someone says "!quoteme"       |
      | Step        | Show a chat message on stream |
    And I tested the rule "Quote me", with "the bridge is finally done"
    When I open the dashboard
    Then the Chat panel says "On stream (test):"
    When I open the layout "Main"
    And I choose "Chat highlight"
    Then the page says "On stream now"

  @screen @real-overlay @chat/long-message-on-stream
  Scenario Outline: A long message fits its card
    When a "<long>" message goes on stream
    Then it is drawn "<size>", inside its card
    And its words are "<words>"

    Examples:
      | long         | size                | words         |
      | short        | at the size I chose | all there     |
      | very long    | smaller             | all there     |
      | far too long | small               | cut off by …  |

  @screen @6b/add-chat-highlight @6b/chat-highlight-settings
  Scenario: Adding the place myself, and setting how long a message stays
    Given I have the layout "Main", with:
      | widget |
      | Chat   |
    And I have the layout "Main" open
    When I open "Add widget"
    Then "Chat highlight" says "one per layout"
    When I choose "Chat highlight"
    Then I am told "Chat highlight spot added above Chat"
    And "Chat highlight" is just above "Chat"
    When I open "Add widget"
    Then I can't press "Chat highlight", as "already in this layout"
    When I press the key "Escape"
    And I choose "Chat highlight"
    Then the page says "Nothing on stream"
    And my settings are:
      | setting        | is  |
      | Hide by itself | off |
    And the page says:
      | words       |
      | Show badges |
      | Show emotes |
      | Name colour |
      | Text size   |
    When I turn on "Hide by itself"
    And I type "60" in "Seconds before it hides, 5 to 300"
    And I press the key "Enter"
    Then the page says "On: it leaves 60 seconds after it shows"

  @screen @chat/look-closer-at-the-highlight
  Scenario: Look closer shows its card large
    Given I have the layout "Main", with:
      | widget         |
      | Chat highlight |
    And I have the layout "Main" open
    When I choose "Chat highlight"
    And I press "Look closer"
    Then the preview shows its card large, with a sample message
