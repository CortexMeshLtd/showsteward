Feature: The menu at the side of the Studio

  @screen @9/home-with-sidebar
  Scenario: Every page is in one of eight groups between Home and Add features
    Given every feature of ShowSteward is in my menu
    When I open the Studio
    Then the Studio is on the Home page
    And "Home" is lit in the menu
    And the menu has:
      | group             | pages                                                                            |
      |                   | Home                                                                             |
      | Alerts and chat   | Alerts, Commands, Channel rewards, Automation, Counters, Quotes                  |
      | Sound             | Music, Mixer, Sounds, Read aloud                                                 |
      | Viewers and games | Viewers, Viewer points, Games, Wheels, Giveaways                                 |
      | Your show         | Running order, Schedule, Raid welcome, Recaps                                    |
      | Safety            | Chat filters, Warnings, Panic button, Mod view                                   |
      | Look              | Themes, Overlay layouts, Game layouts                                            |
      | Connections       | Twitch, OBS, Integrations, Decks, AI assistants                                  |
      | App               | General, Appearance, Hotkeys, Backups and moving, Diagnostics, About and support |
      |                   | Add features                                                                     |
    And each of them opens its page, and none is dimmed
    And "Add features" stays in view as I scroll the menu

  @screen @9/no-animations-in-sidebar
  Scenario: My animations are in Themes, and not in the menu
    When I open the Themes page
    And I press "Animations"
    Then the Studio is on the Animations page
    And "Themes" is lit in the menu
    And the dashboard has no "Animations"

  @screen @9/menu-never-changes
  Scenario: The menu stays the same on a page below another, and in the smallest window
    Given I have the command "!hello"
    And the Studio is 1920 by 1080
    And the groups open in the menu are "Alerts and chat"
    When I open the command "!hello"
    Then "Commands" is lit in the menu
    And the groups open in the menu are "Alerts and chat"
    When I open the Make your own voice page
    Then "Read aloud" is lit in the menu
    And the groups open in the menu are "Alerts and chat, Sound"
    When I open the From Firebot page
    Then "Backups and moving" is lit in the menu
    And the groups open in the menu are "Alerts and chat, Sound, App"
    When the Studio is as small as it goes
    Then the groups open in the menu are "Alerts and chat, Sound, App"
    And the menu is as wide as it was at first

  @screen @shell/page-opens-its-group @shell/folded-group-opens-again @shell/menu-kept-after-closing
  Scenario: A page I arrive at opens its group, and the menu is kept as I leave it
    Given the groups open in the menu are "Look"
    When I open the Hotkeys page
    Then "Hotkeys" is lit in the menu
    And the groups open in the menu are "Look, App"
    When I open the Alerts page
    And I fold "Alerts and chat"
    And I open the Commands page
    Then "Commands" is lit in the menu
    And the groups open in the menu are "Alerts and chat, Look, App"
    When I fold "App"
    And I close the Studio
    And I open the Studio
    Then the groups open in the menu are "Alerts and chat, Look"

  @screen @9/small-window-sidebar-groups
  Scenario: The whole menu can be seen on a small screen
    Given every feature of ShowSteward is in my menu
    And I have never opened a group in the menu
    And the Studio is 1366 by 768
    When I open the Home page
    Then the groups open in the menu are "none"
    And these say:
      | what              | says |
      | Alerts and chat   | 6    |
      | Sound             | 4    |
      | Viewers and games | 5    |
      | Your show         | 4    |
      | Safety            | 4    |
      | Look              | 3    |
      | Connections       | 5    |
      | App               | 6    |
    And the whole menu is in view without scrolling

  @screen @shell/menu-open-on-a-tall-screen @shell/compact-menu
  Scenario: The groups start open where there is room for them all
    Given every feature of ShowSteward is in my menu
    And I have never opened a group in the menu
    And the Studio is 1080 by 1920
    When I open the Home page
    Then the groups open in the menu are "all"
    And each entry of the menu is 34 pixels tall
    When I choose "Compact" for "Density"
    Then each entry of the menu is 28 pixels tall

  @screen @shell/menu-with-arrow-keys @shell/chosen-page-has-the-keyboard
  Scenario: I can use the menu with the keyboard
    Given the groups open in the menu are "none"
    When I go to "Look" with the keyboard
    And I press the key "Down"
    Then the keyboard is on "Connections"
    When I go to "Look" with the keyboard
    And I press the key "Up"
    Then the keyboard is on "Safety"
    When I press the key "Home"
    Then the keyboard is on "Home"
    When I open "App"
    And I go to "General" with the keyboard
    And I press the key "Enter"
    Then the keyboard is on the page's title
    When I press the key "Tab"
    Then the keyboard is on "Start with Windows"
