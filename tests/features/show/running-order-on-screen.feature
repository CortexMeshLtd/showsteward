Feature: The running order on every screen

  Rule: The dashboard's panel

    @screen @52/show-under-way @show/double-click-on-next @show/first-and-last-part-buttons @show/part-in-the-list-offers-to-go
    Scenario: The panel through a whole show
      Given my show "Friday" has the parts:
        | part          | planned    |
        | Starting soon |            |
        | Chat          | 2 minutes  |
        | Gameplay      |            |
        | Ending        |            |
      And the show is in the part "Starting soon"
      When I open the dashboard
      Then the Running order panel's buttons are:
        | button     |
        | Next: Chat |
        | End show   |
      When I double-click "Next: Chat"
      And 60 seconds pass
      Then the Running order panel says:
        | words                       |
        | Chat                        |
        | Part 2 of 4                 |
        | left of 2 min               |
        | 1 part done · Starting soon |
      And its bar is half full
      And "Chat" is marked as the part I am in
      And the Running order panel's buttons are:
        | button                |
        | Back to Starting soon |
        | Next: Gameplay        |
        | End show              |
      When I choose "Gameplay"
      Then I can press "Change this part…"
      When I press "Go to Gameplay now"
      And I press "Next: Ending"
      Then the Running order panel's buttons are:
        | button           |
        | Back to Gameplay |
        | End show         |

    @screen @52/done-parts-fold @show/open-the-done-parts @show/next-with-a-long-name @show/collapsed-panel
    Scenario: A long show folds the parts already done, and fits a narrow panel
      Given my show "Friday" has the parts:
        | part                     |
        | Starting soon            |
        | Chat                     |
        | News                     |
        | Gameplay                 |
        | Poll                     |
        | Break                    |
        | Boss fight               |
        | Community game with chat |
        | Ending                   |
      And the show has gone through its parts to "Boss fight"
      When I open the dashboard
      Then the list "Parts, in order" has:
        | part                                  |
        | 6 parts done · Starting soon to Break |
        | Boss fight                            |
        | Community game with chat              |
        | Ending                                |
      When I press "6 parts done · Starting soon to Break"
      Then the list "Parts, in order" has:
        | part                                  |
        | 6 parts done · Starting soon to Break |
        | Starting soon                         |
        | Chat                                  |
        | News                                  |
        | Gameplay                              |
        | Poll                                  |
        | Break                                 |
        | Boss fight                            |
        | Community game with chat              |
        | Ending                                |
      When I press "6 parts done · Starting soon to Break"
      Then the list "Parts, in order" has:
        | part                                  |
        | 6 parts done · Starting soon to Break |
        | Boss fight                            |
        | Community game with chat              |
        | Ending                                |
      When the Running order panel is 300 wide
      Then "Next: Community game with chat" is on two lines
      And nothing is cut off
      When I choose "Collapse" in the menu of "Running order"
      Then only the top line of the Running order panel is left
      And I can choose these in the menu of "Running order":
        | choice                    |
        | End show                  |
        | Pre-show check settings…  |
        | Expand                    |
        | Remove from the dashboard |
        | Edit layout               |

    @screen @show/keyboard-goes-to-the-part
    Scenario: The keyboard isn't lost when a button goes
      Given my show "Friday" has the parts:
        | part          |
        | Starting soon |
        | Chat          |
      And the show is in the part "Chat"
      And I am on the dashboard
      When I go to "Back to Starting soon" with the keyboard
      And I press the key "Enter"
      Then the keyboard is on "Starting soon"
      When I go to "Next: Chat" with the keyboard
      And I press the key "Enter"
      And I press the key "Enter"
      Then the show is in the part "Chat"
      When I press "Back to Starting soon"
      And I double-click "Next: Chat"
      Then the show is in the part "Chat"

    @screen @show/second-enter-never-ends-the-show-in-the-strip
    Scenario: A second Enter meant for Next doesn't end the show from the compact strip
      Given my show "Friday" has the parts:
        | part          |
        | Starting soon |
        | Chat          |
      And the show is in the part "Starting soon"
      And the compact strip is open
      When I go to "Next: Chat" with the keyboard
      And I press the key "Enter"
      And I press the key "Enter"
      Then the show is in the part "Chat"

  Rule: The Studio's page

    @screen @52/not-on-dashboard @52/running-order-hotkeys
    Scenario: The page puts the panel back on the dashboard, and has the show's three hotkeys
      Given I have the show "Friday"
      And the Running order panel isn't on my dashboard
      When I open the Running order page
      Then the page says "The running order isn't on your dashboard. Start show, Next and Back are on its panel."
      When I press "Put it on the dashboard"
      Then I am told "The running order is on your dashboard"
      And the Running order panel is on my dashboard
      When I set the hotkey for "Next part" to "Ctrl + Alt + F9"
      Then "Next part" says "Ctrl Alt F9"
      And I can set a hotkey for these:
        | hotkey                  |
        | Next part               |
        | Back to the part before |
        | Start or end the show   |

    @screen @52/side-column-names @show/cards-after-the-parts @show/long-show-name
    Scenario: The cards stay in view beside the parts, come after them on a portrait screen, and no name is cut
      Given my show "Charity night for the animal sanctuary with all of my mods" has 30 parts
      And the Studio is 1920 by 1080
      When I open the show "Charity night for the animal sanctuary with all of my mods"
      And I scroll to the last part
      Then these are in view beside the parts:
        | card           |
        | Pre-show check |
        | Going live     |
        | Hotkeys        |
      And "Charity night for the animal sanctuary with all of my mods" is on two lines
      And nothing is cut off
      When the Studio is 1080 by 1920
      Then these are under the parts:
        | card           |
        | Pre-show check |
        | Going live     |
        | Hotkeys        |
