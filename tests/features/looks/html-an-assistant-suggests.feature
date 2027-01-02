Feature: An assistant suggests HTML, and I decide

  Background:
    Given my assistant is connected, and may:
      | permission                          |
      | Look                                |
      | Set up                              |
      | Suggest HTML for widgets and alerts |
    And the theme "Lava lair" is on stream
    And on stream, "Goal bar" says "Nether fund, £35 of £100"

  @core @32a/look-suggested @looks/undo-a-suggested-change
  Scenario Outline: A suggestion changes nothing until I use it, and Undo takes it off again
    Given in the theme "Lava lair", "<widget>" is drawn with "<before>"
    When my assistant suggests HTML for "<widget>"
    Then on stream, "<widget>" is drawn with "<before>"
    And a suggestion for "<widget>" is waiting for me
    When I answer the suggestion for "<widget>" with "Don't use it"
    Then on stream, "<widget>" is drawn with "<before>"
    And the AI assistants page lists:
      | line                                      | note              | buttons |
      | Suggested HTML for <widget>, in Lava lair | you didn't use it |         |
    When my assistant suggests HTML for "<widget>"
    And I answer the suggestion for "<widget>" with "Use on stream"
    Then on stream, "<widget>" is drawn with "the suggested HTML"
    And a suggestion for "<widget>" isn't waiting for me
    And the AI assistants page lists:
      | line                                                   | note                 | buttons |
      | You put its HTML for <widget>, in Lava lair, on stream |                      | Undo    |
      | Suggested HTML for <widget>, in Lava lair              | you put it on stream |         |
    When I undo "You put its HTML for <widget>, in Lava lair, on stream"
    Then on stream, "<widget>" is drawn with "<before>"

    Examples:
      | widget   | before            |
      | Goal bar | the built-in HTML |
      | Goal bar | a red bar         |
      | Alerts   | the built-in HTML |

  @screen @looks/told-of-a-suggestion
  Scenario Outline: I am told a suggestion is waiting
    Given my assistant is connected as "Claude Desktop"
    And in the theme "Lava lair", "<widget>" is drawn with "<before>"
    And my assistant suggested HTML for "<widget>"
    When I open <place>
    Then the page says:
      | words                      |
      | <words>                    |
      | In Lava lair               |
      | your stream hasn't changed |

    Examples:
      | widget   | before            | place                                 | words                                        |
      | Goal bar | the built-in HTML | the dashboard                         | Claude Desktop suggests HTML for Goal bar    |
      | Goal bar | a red bar         | the dashboard                         | Claude Desktop suggests a change to Goal bar |
      | Goal bar | the built-in HTML | the AI assistants page                | Claude Desktop suggests HTML for Goal bar    |
      | Goal bar | the built-in HTML | the settings of the widget "Goal bar" | Claude Desktop suggests HTML for Goal bar    |
      | Alerts   | the built-in HTML | the Alerts page                       | Claude Desktop suggests HTML for Alerts      |

  @screen @looks/change-beside-what-is-there @looks/look-at-a-suggestion
  Scenario: Look at a change beside what is on stream, try both, and leave it for later
    Given my assistant is connected as "Claude Desktop"
    And in the theme "Lava lair", "Goal bar" is drawn with "a red bar"
    And my assistant suggested HTML for "Goal bar", as "A thinner bar leaves room for chat"
    And I am on the AI assistants page
    When I press "Look at it" on "Claude Desktop suggests a change to Goal bar"
    Then the keyboard is on "Decide later"
    And these are drawn side by side:
      | what          | HTML               |
      | On stream now | a red bar          |
      | Suggested     | the suggested HTML |
    And both say "Nether fund, £35 of £100"
    And the page says:
      | words                              |
      | In the assistant's own words       |
      | A thinner bar leaves room for chat |
      | Passed every check                 |
    And the page shows only the lines that change
    When I press "£10 donation"
    Then both say "Nether fund, £45 of £100"
    And nothing is saved
    When I press "Decide later"
    Then "Claude Desktop suggests a change to Goal bar" closes
    And the page says "Claude Desktop suggests a change to Goal bar"

  @screen @32a/look-change-on-stream
  Scenario: Use a suggested change on stream
    Given in the theme "Lava lair", "Goal bar" is drawn with "a red bar"
    And my overlay is open in OBS
    And I am looking at my assistant's HTML for "Goal bar"
    When I press "Use on stream"
    Then on stream, "Goal bar" is drawn with "the suggested HTML"
    And I am told "On stream now"
    And I am told "Undo is in AI assistants and in Versions."

  @screen @32a/look-change-as-draft
  Scenario Outline: Open a suggestion in the editor, and be asked before it replaces changes of mine
    Given in the theme "Lava lair", "Goal bar" is drawn with "a red bar"
    And I changed the HTML of "Goal bar" in "Lava lair" to "a blue bar"
    And ShowSteward crashed
    And I am looking at my assistant's HTML for "Goal bar"
    When I press "Open in the editor"
    Then I am asked "Replace your changes to Goal bar?"
    And my unsaved HTML for "Goal bar" in "Lava lair" is "a blue bar"
    When I answer "<answer>"
    And I open the HTML of "Goal bar" in "Lava lair"
    Then the editor has "<HTML>"
    And the page says "HTML not saved"

    Examples:
      | answer             | HTML               |
      | Replace my changes | the suggested HTML |
      | Keep my changes    | a blue bar         |

  @screen @looks/suggestion-straight-into-the-editor
  Scenario: With nothing of mine to replace, a suggestion opens in the editor straight away
    Given I am looking at my assistant's HTML for "Goal bar"
    When I press "Open in the editor"
    Then the theme "Lava lair" opens at "Goal bar"
    And the editor has "the suggested HTML"
    And the page says "HTML not saved"

  @core @looks/suggestion-thrown-away
  Scenario: Throw a suggestion away in the editor
    Given in the theme "Lava lair", "Goal bar" is drawn with "a red bar"
    And my assistant suggested HTML for "Goal bar"
    When I answer the suggestion for "Goal bar" with "Open in the editor"
    Then my unsaved HTML for "Goal bar" in "Lava lair" is "the suggested HTML"
    When I throw away my changes to "Lava lair"
    Then in the theme "Lava lair", "Goal bar" is drawn with "a red bar"
    And I have no unsaved HTML in "Lava lair"

  @core @looks/change-from-an-older-version @looks/unsaved-changes-stay-mine
  Scenario: It never gets my unsaved changes, and can't replace HTML newer than it has read
    Given in the theme "Lava lair", "Goal bar" is drawn with "a red bar"
    And I changed the HTML of "Goal bar" in "Lava lair" to "a blue bar"
    When my assistant reads the HTML of "Goal bar"
    Then my assistant gets "a red bar"
    When I save the theme "Lava lair"
    And my assistant suggests HTML for "Goal bar"
    Then a suggestion for "Goal bar" isn't waiting for me
    And my assistant gets "a blue bar"

  @core @looks/suggestion-answered-twice @looks/using-a-change-keeps-my-unsaved-one
  Scenario: A suggestion can only be answered once, and using one leaves my unsaved changes alone
    Given I changed the HTML of "Goal bar" in "Lava lair" to "a blue bar"
    And my assistant suggested HTML for "Goal bar"
    When I answer the suggestion for "Goal bar" with "Don't use it"
    And I answer the suggestion for "Goal bar" with "Use on stream"
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    And I am told "That suggestion isn't waiting any more. It may have been answered in another window."
    When my assistant suggests HTML for "Goal bar"
    And I answer the suggestion for "Goal bar" with "Use on stream"
    Then on stream, "Goal bar" is drawn with "the suggested HTML"
    And my unsaved HTML for "Goal bar" in "Lava lair" is "a blue bar"

  @screen @looks/newer-one-while-i-look @looks/answered-in-another-window
  Scenario: A newer one comes while I am looking, and is then answered in another window
    Given I am looking at my assistant's HTML for "Goal bar"
    When my assistant suggests HTML for "Goal bar"
    Then the page says "has just sent a newer version of this"
    And I can't press "Use on stream"
    When I press "Show the newer one"
    Then the preview is drawn with "the newer suggested HTML"
    And I can press "Use on stream"
    When the suggestion for "Goal bar" is answered in another window
    Then the page says "This isn't waiting any more"
    And I can't press "Use on stream"

  @screen @looks/use-it-in-a-theme
  Scenario: With no goal bar on my overlay I can use it in the theme
    Given my overlay is empty
    And I am looking at my assistant's HTML for "Goal bar"
    When I press "Use it in Lava lair"
    Then I am told "Lava lair has it now"

  @core @looks/used-in-a-theme
  Scenario: HTML used in the theme isn't waiting any more
    Given my overlay is empty
    And my assistant suggested HTML for "Goal bar"
    When I answer the suggestion for "Goal bar" with "Use it in Lava lair"
    Then in the theme "Lava lair", "Goal bar" is drawn with "the suggested HTML"
    And a suggestion for "Goal bar" isn't waiting for me
    And the AI assistants page lists:
      | line                                         | note        | buttons |
      | You used its HTML for Goal bar, in Lava lair |             | Undo    |
      | Suggested HTML for Goal bar, in Lava lair    | you used it |         |

  @core @looks/bad-suggestion-never-shown @looks/unseen-html-cant-be-changed-by-it
  Scenario: Suggestions that can't be used never reach me
    Given the HTML of "Chat" in "Lava lair" came in a file, and I haven't looked at it
    When my assistant suggests HTML for "Goal bar", with "a script" on line 4
    Then my assistant is told "Scripts can't be used in this HTML.", of line 4
    And the AI assistants page lists:
      | line                            |
      | Suggested HTML that didn't pass |
    And a suggestion for "Goal bar" isn't waiting for me
    When my assistant suggests HTML for "Chat"
    Then my assistant is told "the streamer has to look at it before anybody can change it"
    And a suggestion for "Chat" isn't waiting for me
    When I put the theme "Marquee" on stream
    And my assistant suggests HTML for "Goal bar"
    Then my assistant is told "comes with ShowSteward and has no HTML of its own. Make a copy of it"
    And my assistant is told:
      | words                                                    |
      | or the streamer has to press "Edit the HTML" in it first |
    And a suggestion for "Goal bar" isn't waiting for me

  @core @looks/newer-suggestion-replaces-older @looks/suggestions-go-with-the-assistant
  Scenario: Only the newest of the same waits, and those of an assistant I remove go
    Given my assistant is connected as "Claude Desktop"
    And my assistant suggested HTML for "Alerts"
    And I answered the suggestion for "Alerts" with "Use on stream"
    When my assistant suggests HTML for "Goal bar"
    And my assistant suggests HTML for "Goal bar"
    Then these suggestions are waiting for me:
      | for      | from           | which     |
      | Goal bar | Claude Desktop | the newer |
    When my assistant suggests HTML for "Chat"
    And Codex suggests HTML for "Goal bar"
    Then these suggestions are waiting for me:
      | for      | from           | which     |
      | Goal bar | Codex          | the only  |
      | Chat     | Claude Desktop | the only  |
      | Goal bar | Claude Desktop | the newer |
    When I delete the assistant "Claude Desktop"
    Then these suggestions are waiting for me:
      | for      | from  | which    |
      | Goal bar | Codex | the only |
    And on stream, "Alerts" is drawn with "the suggested HTML"

  @core @looks/a-whole-theme-can-wait
  Scenario: HTML for a whole theme can wait at once, and no more than that
    Given my assistant suggested HTML for "every widget and alerts"
    And I have the layout "Main", with:
      | widget   | name     |
      | Goal bar | New roof |
    When my assistant suggests HTML for "New roof"
    Then my assistant is told "suggestions are waiting for the streamer already. Ask them to answer those first."
    And a suggestion for "New roof" isn't waiting for me
    And a suggestion for "every widget and alerts" is waiting for me

  @screen @32a/chat-look-side-by-side @looks/suggested-chat-is-made-up
  Scenario: A change to my chat is shown beside the chat as it is, never with my viewers in it
    Given in the theme "Lava lair", "Chat" is drawn with "a red chat"
    And Kettle_Kat said "hello" in chat
    And my assistant suggested HTML for "Chat"
    When I press "Look at it"
    Then these are drawn side by side:
      | what          | HTML               |
      | On stream now | a red chat         |
      | Suggested     | the suggested HTML |
    And both say "3 made-up messages, the newest DeeDeeBricks: are we doing the nether tonight?"
    And neither says "hello"
    When I press "A mod's message"
    Then both say "4 made-up messages, the newest PixelWarden: the plan is in the pinned message"

  @screen @32a/card-looks-stages
  Scenario Outline: Try every kind of card before I use it
    Given I am looking at my assistant's HTML for "<card>"
    When I press "<button>"
    Then the preview is drawn with "the suggested HTML"
    And the preview shows "<stage>"
    And nothing is saved

    Examples:
      | card           | button          | stage                                          |
      | Poll           | Voting ends     | Final result                                   |
      | Prediction     | It locks        | Locked                                         |
      | Hype train bar | A new level     | level 4                                        |
      | Chat highlight | A mod's message | PixelWarden: the plan is in the pinned message |
      | Giveaway card  | The draw        | the names going by                             |
      | Heist card     | The result      | 3 got away, alexplays +2,000                   |

  @screen @32a/alert-looks-on-time-line
  Scenario: The suggested alert plays beside the one I have, and starts with the next alert
    Given in the theme "Lava lair", "Alerts" is drawn with "a red card"
    And my assistant suggested HTML for "Alerts"
    When I press "Look at it"
    Then these are drawn side by side:
      | what          | HTML               |
      | On stream now | a red card         |
      | Suggested     | the suggested HTML |
    And both say "a made-up follow"
    When I move the time line to 1 second
    Then both are 1 second in
    When I choose "Raid" for "Which alert to try on both"
    Then both say "a made-up raid"
    When I press "Use on stream"
    Then I am told "On stream from the next alert"

  @screen @looks/alert-on-stream-ends-as-it-began
  Scenario: New HTML for alerts leaves the alert on stream alone
    Given in the theme "Lava lair", "Alerts" is drawn with "a red card"
    And Kettle_Kat's follow alert is playing
    When I change the HTML of "Alerts" in "Lava lair" to "a blue card"
    And I save the theme "Lava lair"
    Then on stream, "Alerts" is drawn with "a red card"
    When Kettle_Kat's follow alert finishes
    And 2 seconds pass
    And OtherStreamer raids me with 42 viewers
    Then on stream, "Alerts" is drawn with "a blue card"
