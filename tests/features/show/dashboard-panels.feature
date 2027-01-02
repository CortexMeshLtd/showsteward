Feature: Laying out my dashboard

  Rule: As it starts

    @screen @1a/landscape-layout @1a/nothing-connected-panels @1a/top-bar @63/greyed-out-signed-out
    Scenario: The dashboard before anything is connected
      Given I have just installed ShowSteward
      And the starter music is switched off
      And OBS is closed
      And the dashboard is 1920 by 1080
      When I open the dashboard
      Then my dashboard has:
        | left | right    |
        | Chat | Music    |
        | Chat | OBS      |
        | Chat | Activity |
      And every panel's header has a grip, its name and a "…" menu
      And the panels say, with a button:
        | panel | says                            | button          |
        | Chat  | Connect Twitch to see your chat | Connect Twitch  |
        | Music | No music yet                    | Add music       |
        | OBS   | Open OBS and ShowSteward will find it. | Help me connect |
      And I can't press "Raid"
      And the top bar has, from left to right:
        | what        |
        | Health pill |
        | Windows     |
        | Edit layout |
      And the title bar has no category

    @screen @1a/tall-window-starts-portrait @1a/edit-layout-bar
    Scenario: On a tall monitor it starts in one column, and Edit layout has everything for moving panels
      Given I have just installed ShowSteward
      And the dashboard is on a portrait monitor
      When I open the dashboard
      Then my dashboard has:
        | one column |
        | Chat       |
        | Music      |
        | OBS        |
        | Activity   |
      When I press "Edit layout"
      Then "Portrait" is chosen
      And the page says "Editing layout"
      And I can press:
        | button    |
        | Landscape |
        | Portrait  |
        | Compact   |
        | My layout |
        | Add panel |
        | Reset     |
        | Done      |
      And every panel has a dashed outline

  Rule: Moving and sizing panels

    @screen @1a/drag-panel-beside-another
    Scenario: Dragging a panel, and then the edges between them
      Given the dashboard is 1920 by 1080
      And I am editing the "Landscape" layout as it started
      When I hold the panel "Music" over the right of "OBS"
      Then Chat, OBS and Activity have a drop zone on each side, and the board on each edge
      And the zone on the right of "OBS" is lit, with a box that says "Music"
      When I press the key "Esc"
      Then my dashboard has:
        | left | right    |
        | Chat | Music    |
        | Chat | OBS      |
        | Chat | Activity |
      When I drag the panel "Music" to the right of "OBS"
      Then my dashboard has:
        | left | middle   | right    |
        | Chat | OBS      | Music    |
        | Chat | Activity | Activity |
      And "OBS" and "Music" are as wide as each other
      When I drag the edge between "OBS" and "Music" to the left
      Then "Music" is wider and "OBS" is narrower
      When I drag the edge between "Chat" and "OBS" to the left
      Then "OBS" is wider and "Chat" is narrower

    @screen @1a/edge-stays-under-the-pointer
    Scenario: An edge I drag stays under the pointer
      Given the dashboard is 1920 by 1080
      When I drag the edge between "Chat" and "Music" 300 pixels to the right
      Then the edge between "Chat" and "Music" has moved 300 pixels to the right
      When I drag the edge between "Chat" and "Music" 500 pixels to the left
      Then the edge between "Chat" and "Music" has moved 500 pixels to the left

    @screen @1a/move-panels-by-keyboard
    Scenario Outline: The arrow keys move a panel and say where it is now
      Given I am editing my layout, with:
        | left | middle   | right    |
        | Chat | OBS      | Music    |
        | Chat | Activity | Activity |
      When I go to "Move OBS" with the keyboard
      And I press the key "<key>"
      Then I am told "<where>"
      And the keyboard is on "Move OBS"

      Examples:
        | key   | where                 |
        | Right | OBS: right of Music   |
        | Down  | OBS: left of Activity |

    @screen @show/size-panel-by-keyboard
    Scenario: Shift and an arrow change a panel's size, and Tab goes on to the next one
      Given the dashboard is 1920 by 1080
      And I am editing the "Landscape" layout as it started
      When I go to "Move Chat" with the keyboard
      Then these keys change its size:
        | key           | Chat is  |
        | Shift + Right | wider    |
        | Shift + Left  | narrower |
      And the keyboard is on "Move Chat"
      When I press Tab until I have been through Chat
      Then the keyboard is on "Move Music"
      When I go to "Move OBS" with the keyboard
      Then these keys change its size:
        | key          | OBS is  |
        | Shift + Down | taller  |
        | Shift + Up   | shorter |
      And the keyboard is on "Move OBS"

  Rule: Adding, folding and removing panels

    @screen @1a/add-fold-remove-panels
    Scenario: Panels are added, folded and removed, and Undo puts back only what I removed
      Given I am editing the "Landscape" layout as it started
      When I press "Add panel"
      Then I can choose these for "Add panel":
        | choice              |
        | Counters            |
        | Poll and prediction |
        | Reward requests     |
        | Running order       |
        | Chatters            |
        | Ads                 |
        | Stream info         |
        | Giveaway            |
        | Mixer               |
      When I choose "Counters"
      And I choose "Collapse" in the menu of "Activity"
      Then "Activity" is only its header
      When I choose "Remove from the dashboard" in the menu of "Counters"
      Then I am told "Counters is off the dashboard"
      When I press "Undo"
      Then the Counters panel is on my dashboard
      And "Activity" is only its header
      When I choose "Expand" in the menu of "Activity"
      Then "Activity" shows its list

    @screen @show/panel-beside-another-folds-sideways
    Scenario: A panel beside another folds to a narrow strip, and with no panels there is a way back
      Given I am editing my layout, with:
        | left | right |
        | OBS  | Music |
      When I choose "Collapse" in the menu of "Music"
      Then "Music" is a narrow strip with its name on it
      And "OBS" takes the room it had
      When I choose "Remove from the dashboard" in the menu of "Music"
      And I choose "Remove from the dashboard" in the menu of "OBS"
      Then the page says "No panels on the dashboard"
      And I can press "Edit layout"

    @screen @show/every-panel-added
    Scenario: With every panel added, there is nothing left to add
      Given every panel but "Mixer" is on my dashboard
      When I press "Edit layout"
      And I press "Add panel"
      And I choose "Mixer"
      Then I can't press "Add panel", as "Every panel is on the dashboard"

    @screen @show/new-panel-has-room @1a/wide-screen-added-panel
    Scenario Outline: A panel I add leaves room for the others
      Given the dashboard is <size>
      And I am editing the "<layout>" layout as it started
      And I have 7 counters
      And my overlay is open in OBS
      When I press "Add panel"
      And I choose "Counters"
      Then "Counters" is <place> "<of>"
      And the Activity panel shows at least <lines> lines
      And the Counters panel shows at least <counters> of my counters
      And no panel needs the dashboard to be scrolled

      Examples:
        | size         | layout    | place    | of       | lines | counters |
        | 2560 by 1440 | Landscape | right of | Activity | 8     | 7        |
        | 1920 by 1080 | Landscape | right of | Activity | 8     | 7        |
        | 1366 by 768  | Landscape | below    | Activity | 4     | 1        |
        | 1080 by 1920 | Portrait  | right of | Activity | 8     | 6        |

  Rule: Keeping it

    @screen @1a/portrait-and-my-layout
    Scenario: Each layout keeps its own changes, and My layout starts as a copy
      Given I am editing the "Landscape" layout as it started
      When I drag the panel "Music" to the right of "OBS"
      And I choose "Portrait"
      And I drag the panel "Music" to the right of "OBS"
      Then my dashboard has:
        | left     | right    |
        | Chat     | Chat     |
        | OBS      | Music    |
        | Activity | Activity |
      When I choose "My layout"
      Then my dashboard has:
        | left     | right    |
        | Chat     | Chat     |
        | OBS      | Music    |
        | Activity | Activity |
      When I drag the panel "Chat" to the right of "the board"
      Then my dashboard has:
        | left     | middle   | right |
        | OBS      | Music    | Chat  |
        | Activity | Activity | Chat  |
      When I choose "Landscape"
      Then my dashboard has:
        | left | middle   | right    |
        | Chat | OBS      | Music    |
        | Chat | Activity | Activity |
      When I choose "My layout"
      And I press "Reset"
      Then my dashboard has:
        | left | right    |
        | Chat | Music    |
        | Chat | OBS      |
        | Chat | Activity |

    @screen @1a/compact-strip-and-back
    Scenario: My layout comes back after Reset, the compact strip and a lost background service
      Given I am editing the "Landscape" layout as it started
      When I drag the panel "Music" to the right of "OBS"
      And I press "Reset"
      Then my dashboard has:
        | left | right    |
        | Chat | Music    |
        | Chat | OBS      |
        | Chat | Activity |
      When I press "Undo"
      And I press "Compact"
      And I press "Back to full dashboard"
      Then my dashboard has:
        | left | middle   | right    |
        | Chat | OBS      | Music    |
        | Chat | Activity | Activity |
      And the page doesn't say "Editing layout"
      When I press "Edit layout"
      And ShowSteward doesn't answer the page
      And I drag the panel "Chat" to the right of "the board"
      And I press "Done"
      Then I am told "Layout not saved yet"
      When ShowSteward answers the page again
      And I close the dashboard
      And I open the dashboard
      Then my dashboard has:
        | left     | middle   | right |
        | OBS      | Music    | Chat  |
        | Activity | Activity | Chat  |

    @journey @1a/layout-saved-after-restart
    Scenario: My layout is there after a restart
      Given I am editing the "Landscape" layout as it started
      When I drag the panel "Music" to the right of "OBS"
      And I press "Done"
      Then I am told "Layout saved"
      When ShowSteward restarts
      Then my dashboard has:
        | left | middle   | right    |
        | Chat | OBS      | Music    |
        | Chat | Activity | Activity |
