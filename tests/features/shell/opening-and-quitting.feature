Feature: Opening ShowSteward, opening it twice, and quitting

  @journey @1/one-window-on-dashboard @shell/second-opening-shows-window @1/close-to-tray @34/quit-closes-everything
  Scenario: From opening to quitting
    Given setup is finished
    And I am signed in to Twitch
    When I start ShowSteward
    Then the dashboard opens
    And ShowSteward has 1 window
    When I start ShowSteward
    Then ShowSteward has 1 window
    When I close the dashboard
    And Kettle_Kat follows me
    And I start ShowSteward
    Then the dashboard opens
    And Activity says "Kettle_Kat followed"
    When I open the Studio
    And I press "Quit ShowSteward" on "the tray icon"
    Then every ShowSteward window is closed
    And nothing of ShowSteward is running

  @core @shell/alerts-play-without-windows
  Scenario: Alerts play with every window closed
    Given I am live
    And every ShowSteward window is closed
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays

  @core @1/older-core-still-running @shell/older-one-wont-stop
  Scenario Outline: Opening it while <what> runs in the background
    Given <what> runs in the background
    When I start ShowSteward
    Then <what happens>

    Examples:
      | what                             | what happens                                                                                         |
      | nothing of ShowSteward           | a new background service starts                                                                      |
      | the same version                 | the dashboard uses the one that runs, and no other starts                                            |
      | an older version                 | the older one stops, and a new background service starts                                             |
      | an older version that won't stop | I am told to choose "Quit" from the ShowSteward icon in the system tray, then open ShowSteward again |

  @screen @2c/already-running-window
  Scenario: The copy that is open doesn't answer
    Given ShowSteward is open and doesn't answer
    When I start ShowSteward
    Then the page says "ShowSteward is already running"
    And I can press:
      | button                |
      | Bring it to the front |
      | It isn't responding   |
      | Close this            |

  @screen @shell/asked-and-still-stuck @shell/stuck-without-asking-again @shell/stuck-copy-wont-close
  Scenario Outline: "<button>", when the other copy is stuck for good
    Given ShowSteward is open and doesn't answer
    And Windows won't let it be closed
    When I start ShowSteward
    And I press "<button>"
    And 4 seconds pass
    Then the page says "<words>"
    When I press "Restart ShowSteward"
    Then the page says:
      | words                                                  |
      | ShowSteward could not close it                         |
      | Close ShowSteward in Task Manager, then open it again. |

    Examples:
      | button                | words                                             |
      | Bring it to the front | It didn't come to the front: it isn't responding. |
      | It isn't responding   | Restart ShowSteward                               |

  @screen @shell/leaving-the-small-window
  Scenario Outline: Leaving it as it is, when <I leave>
    Given ShowSteward is open and doesn't answer
    When I start ShowSteward
    And <I leave>
    Then "ShowSteward is already running" closes
    And the dashboard is the one that was open

    Examples:
      | I leave               |
      | I press "Close this"  |
      | I press the key "Esc" |

  @core @shell/stuck-copy-is-replaced @shell/stuck-copy-answers-late
  Scenario Outline: The stuck copy, after <I press>
    Given ShowSteward is open and doesn't answer
    And I have the command "!hello", with:
      | what          | is    |
      | Reply in chat | Hello |
    When I start ShowSteward
    And <I press>
    And the stuck copy <does>
    Then "ShowSteward is already running" closes
    And the dashboard <happens>
    When Kettle_Kat follows me
    And Kettle_Kat says "!hello" in chat
    Then Kettle_Kat's follow alert plays
    And ShowSteward says "Hello" in chat

    Examples:
      | I press                         | does                 | happens                  |
      | I press nothing                 | answers after all    | is the one that was open |
      | I press "Bring it to the front" | answers after all    | is the one that was open |
      | I press "Restart ShowSteward"   | answers after all    | is a new one             |
      | I press "Restart ShowSteward"   | still doesn't answer | is a new one             |

  @core @34/obs-source-put-back
  Scenario: What a rule showed or hid for a set time is put back when I quit
    Given OBS has the scenes:
      | scene  | sources          |
      | Gaming | Webcam, Confetti |
    And the source "Confetti" is hidden in the scene "Gaming"
    And I have these rules:
      | name     | When            | Then                                                 |
      | Confetti | someone follows | Show the source "Confetti" in "Gaming" for 5 minutes |
      | Hide me  | someone follows | Hide the source "Webcam" in "Gaming" for 5 minutes   |
    When Kettle_Kat follows me
    Then the source "Confetti" isn't hidden in the scene "Gaming"
    And the source "Webcam" is hidden in the scene "Gaming"
    When I close ShowSteward
    Then the source "Confetti" is hidden in the scene "Gaming"
    And the source "Webcam" isn't hidden in the scene "Gaming"
    When I start ShowSteward
    And Kettle_Kat follows me
    Then the source "Confetti" isn't hidden in the scene "Gaming"
    And the source "Webcam" is hidden in the scene "Gaming"
    When OBS closes
    And ShowSteward restarts
    And OBS opens
    Then the source "Confetti" is hidden in the scene "Gaming"
    And the source "Webcam" isn't hidden in the scene "Gaming"

  @core @shell/change-kept-when-windows-ends @shell/windows-is-not-held-up
  Scenario: Windows shuts down straight after a viewer earned something
    Given I am live
    When Kettle_Kat says "hello" in chat
    And Windows shuts down
    Then Windows isn't held up
    When I start ShowSteward
    Then Kettle_Kat has 2 Coins
    When my disk is full
    And Rookwood says "hello" in chat
    And Windows shuts down
    Then Windows isn't held up

  @core @34/mine-kept @34/text-pop-kept @34/files-kept @34/alerts-and-commands-kept
  Scenario: Everything I made is there after a restart, and still plays
    Given I have the animation "My text pop", with:
      | what    | is           |
      | Words   | Hello {user} |
      | Length  | 4 seconds    |
      | Effects | Hearts       |
    And I added these files:
      | name        | kind    |
      | My logo.png | Picture |
      | My clip.mp4 | Video   |
      | My bell.ogg | Sound   |
      | My letters  | Font    |
    And these play the animation "My text pop":
      | what   |
      | Follow |
      | !hello |
    When I rename my file "My logo.png" to "Our logo"
    And ShowSteward restarts
    Then the animation "My text pop" is as I left it
    And my files are:
      | name        |
      | My letters  |
      | My bell.ogg |
      | My clip.mp4 |
      | Our logo    |
    When Kettle_Kat follows me
    Then the animation "My text pop" plays
    When Rookwood says "!hello" in chat
    Then the animation "My text pop" plays

  @by-hand @to-build @shell/quit-from-real-tray @1/windows-restart-keeps-change @shell/really-frozen-copy @shell/first-opening-after-real-update
  Scenario: With real Windows
    Given I gave a viewer some points in Viewers
    When I restart Windows straight away
    Then Windows isn't held up for more than a few seconds, and the viewer still has the points once ShowSteward is open again
    When I freeze ShowSteward's window with "Suspend Process" in Resource Monitor, open it from the Start menu, and press "Bring it to the front" and then "Restart ShowSteward"
    Then ShowSteward's window opens again, and a test alert still plays in OBS
    When I install a newer version while this one runs in the background, and open it
    Then the window opens and works, and nothing says "unknown method"
    When I open the Studio, and choose "Quit ShowSteward" from the tray icon
    Then the tray icon goes, both windows close, and Task Manager has nothing called ShowSteward
