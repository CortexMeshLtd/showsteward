Feature: Change a widget's HTML and see it before my viewers do

  Background:
    Given the theme "My Marquee" is on stream
    And in the theme "My Marquee", "Goal bar" is drawn with "the built-in HTML"
    And on stream, "Goal bar" says "Nether fund, £35 of £100"

  @screen @86/edit-with-preview @looks/try-a-goal-bar
  Scenario: The preview follows as I type, and I can try my goal bar without touching the real one
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    When I choose "Both" for "Show"
    And I type "<b>{name}, {amount} of {target}</b>" in "HTML"
    And I type "b { color: red }" in "CSS"
    Then the preview is drawn with "the HTML and the CSS I typed"
    And the page says:
      | words                                                                |
      | HTML not saved                                                       |
      | My Marquee has its own HTML for this. Your other themes keep theirs. |
    When I press "£10 donation"
    Then the preview shows "Nether fund, £45 of £100"
    When I press "Goal reached"
    Then the preview shows "Nether fund, £100 of £100"
    When I press "Start again"
    Then the preview shows "Nether fund, £35 of £100"
    When I press "A very long name"
    Then the preview shows "Getting everyone home from the nether, £35 of £100"
    And nothing is saved

  @core @looks/saved-html-on-stream
  Scenario: My HTML goes on stream when I save it, and never before
    When I change the HTML of "Goal bar" in "My Marquee" to "a red bar"
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    And my unsaved HTML for "Goal bar" in "My Marquee" is "a red bar"
    When I save the theme "My Marquee"
    And 2 seconds pass
    Then on stream, "Goal bar" is drawn with "a red bar"
    And on stream, "Goal bar" says "Nether fund, £35 of £100"
    And the versions of "Goal bar" in "My Marquee" are:
      | version | HTML              |
      | 2       | a red bar         |
      | 1       | the built-in HTML |
    When I change the HTML of "Goal bar" in "My Marquee" to "a blue bar"
    And I change the HTML of "Chat" in "My Marquee" to "a blue chat"
    And I save the theme "My Marquee"
    Then on stream, "Goal bar" is drawn with "a blue bar"
    And on stream, "Chat" is drawn with "a blue chat"

  @screen @looks/checks-say-how-quick
  Scenario Outline: The checks say what could slow my stream, and still let me save
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    When I change the HTML of "Goal bar" in "My Marquee" to "<HTML>"
    And I open "Checks"
    Then the checks say "<words>"
    And I can press "Save"

    Examples:
      | HTML                                             | words                                |
      | one that takes 3 ms to draw                      | Quick to draw: 3 ms a frame          |
      | one that takes 5 ms to draw                      | Slow to draw: 5 ms a frame           |
      | one that takes 13 ms to draw                     | Slow to draw: 13.0 ms a frame        |
      | a big blur on .bar that drops frames as it moves | This drops frames while it moves     |
      | a big blur on .bar that drops frames as it moves | The likely cause is the blur on .bar |
      | a bar 12 px taller than its box                  | Bigger than its box: 12 px cut off   |

  @screen @86/mistakes-by-line
  Scenario: Every mistake is marked on its line, and I can't save until all are put right
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    When I put "<script></script>" on line 2 of the HTML of "Goal bar"
    And I put "<style></style>" on line 3 of the HTML of "Goal bar"
    Then the preview is drawn with "the last HTML that was right"
    And the page says:
      | words                                            |
      | 2 problems to fix before you can save            |
      | HTML, line 2 Scripts can't be used in this HTML. |
      | HTML, line 3 <style> can't be used here.         |
    And I can't press "Save", as "Fix the problems in Goal bar first"
    When I press the key "Ctrl + S"
    Then I am told "Not saved"
    And nothing is saved
    When I press "HTML, line 3"
    Then the keyboard is on "line 3 of the HTML"
    When I put the HTML of "Goal bar" right
    And I press the key "Ctrl + S"
    Then I am told "Saved. My Marquee is updated in OBS."
    And the page says "No problems"

  @screen @86/editor-by-keyboard
  Scenario: The code works with the keyboard alone
    Given I opened the HTML of "Goal bar" with the keyboard only
    And the keyboard is on "line 2 of the HTML"
    When I press the key "Tab"
    Then the editor has "line 2 two spaces further in"
    When I press the key "Ctrl + Z"
    Then the editor has "the HTML I had"
    And the keyboard is on "line 2 of the HTML"
    When I press the key "Ctrl + Y"
    Then the editor has "line 2 two spaces further in"
    And the keyboard is on "line 2 of the HTML"
    When I press the key "Ctrl + S"
    Then I am told "Saved. My Marquee is updated in OBS."
    When I press the key "Escape"
    And I press the key "Tab"
    Then the keyboard is out of the code
    And I am not asked anything

  @screen @looks/next-mistake-by-keyboard
  Scenario: F8 goes from one mistake to the next, and round again
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    When I put "<script></script>" on line 2 of the HTML of "Goal bar"
    And I put "@import" on line 1 of the CSS of "Goal bar"
    And I press the key "F8"
    Then the keyboard is on "line 2 of the HTML"
    When I press the key "F8"
    Then the keyboard is on "line 1 of the CSS"
    When I press the key "F8"
    Then the keyboard is on "line 2 of the HTML"

  @screen @looks/list-marks-what-is-not-saved
  Scenario: The list of widgets marks each one I haven't saved
    Given I changed the HTML of "Goal bar" in "My Marquee" to "a red bar"
    And I changed the HTML of "Chat" in "My Marquee" to "a red chat"
    When I open the HTML of "Goal bar" in "My Marquee"
    Then the page says "Goal bar, not saved"
    And the page says "Chat, not saved"
    When I press "Save"
    Then I am told "Saved. My Marquee is updated in OBS."
    And the page doesn't say ", not saved"

  # A mistake in one widget holds back every other in the same save.
  @core @looks/what-html-cant-have
  Scenario Outline: What my HTML can't have never reaches my stream
    Given I changed the HTML of "Chat" in "My Marquee" to "a red chat"
    When I change the HTML of "Goal bar" in "My Marquee" to "<HTML>"
    And I save the theme "My Marquee"
    Then I am told "There is something to put right in the HTML for Goal bar, line <line>: <words>"
    And I am told "Nothing was saved."
    And on stream, "Goal bar" looks as it did
    And on stream, "Chat" looks as it did

    Examples:
      | HTML                                                    | line          | words                                                        |
      | a script on line 4                                      | 4 of its HTML | Scripts can't be used in this HTML.                          |
      | something that runs when it is clicked on line 4        | 4 of its HTML | onclick runs a script, so it can't be used.                  |
      | something that runs when a picture is missing on line 4 | 4 of its HTML | onerror runs a script, so it can't be used.                  |
      | a link that runs a script on line 4                     | 4 of its HTML | javascript:go() can't be used here.                          |
      | a picture from the internet on line 4                   | 4 of its HTML | A widget can't load anything from the internet               |
      | a font from the internet on line 4 of its CSS           | 4 of its CSS  | A widget can't load anything from the internet               |
      | styles from the internet on line 4                      | 4 of its HTML | <link> can't be used in this HTML.                           |
      | another web page on line 4                              | 4 of its HTML | <iframe> can't be used in this HTML.                         |
      | a form on line 4                                        | 4 of its HTML | <form> can't be used, as nothing can be sent from a widget.  |
      | a video or a sound from a file on line 4                | 4 of its HTML | <video> can't be used in this HTML.                          |
      | a picture that isn't one of its own on line 4           | 4 of its HTML | There is no file called wood.png.                            |
      | just over 64 KB                                         | 1 of its HTML | This is 65 KB. The HTML and CSS together can be up to 64 KB. |
      | 2,001 parts                                             | 1 of its HTML | This HTML has 2,001 parts. Up to 2,000 can be in one widget. |
      | parts inside each other 65 deep on line 4               | 4 of its HTML | This is 65 tags deep. Up to 64 can be inside each other.     |

  @core @looks/anything-that-draws-is-allowed
  Scenario Outline: Anything that only draws is allowed, up to its size
    When I change the HTML of "Goal bar" in "My Marquee" to "<HTML>"
    And I save the theme "My Marquee"
    Then on stream, "Goal bar" is drawn with "<HTML>"

    Examples:
      | HTML                            |
      | a movement that never stops     |
      | a blur and a shadow             |
      | a drawing made of shapes        |
      | a picture I added to it         |
      | a font I added to it            |
      | exactly 64 KB                   |
      | 2,000 parts                     |
      | parts inside each other 64 deep |
      | 20 pictures and fonts           |

  @screen @looks/no-room-for-another-file
  Scenario: There is room for 20 pictures and fonts
    Given I changed the HTML of "Goal bar" in "My Marquee" to "20 pictures and fonts"
    And the HTML of "Goal bar" is open in the theme "My Marquee"
    When I open "Picture or font…"
    And I choose "A picture…"
    And I choose the file "One more.png"
    Then I am told "No room for another file"
    And the editor has "20 pictures and fonts"

  @screen @looks/html-changed-somewhere-else
  Scenario Outline: The same HTML was changed in another window
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    When I change the HTML of "Goal bar" in "My Marquee" to "a red bar"
    And the theme "My Marquee" is changed in another window
    Then the page says "This HTML was changed somewhere else"
    When I press "<button>"
    Then the editor has "<HTML>"
    And the page <says it> "HTML not saved"
    And in the theme "My Marquee", "Goal bar" is drawn with "the other window's HTML"

    Examples:
      | button             | HTML                    | says it     |
      | Show the newer one | the other window's HTML | doesn't say |
      | Keep mine          | a red bar               | says        |

  @core @looks/older-html-cant-replace-newer
  Scenario: Changes made to an older version can't replace a newer one
    Given I changed the HTML of "Goal bar" in "My Marquee" to "a red bar"
    When the theme "My Marquee" is changed in another window
    And I save the theme "My Marquee"
    Then I am told "The HTML for Goal bar was changed somewhere else. Look at it as it is now, then save again. Nothing was saved."
    And on stream, "Goal bar" is drawn with "the other window's HTML"
    And my unsaved HTML for "Goal bar" in "My Marquee" is "a red bar"

  @core @looks/html-cant-be-stored
  Scenario: HTML that can't be stored on this computer stays off stream, and isn't lost
    Given I changed the HTML of "Goal bar" in "My Marquee" to "a red bar"
    And my disk is full
    When I save the theme "My Marquee"
    Then on stream, "Goal bar" looks as it did
    And my unsaved HTML for "Goal bar" in "My Marquee" is "a red bar"

  @screen @86/leave-without-saving
  Scenario: Leaving with my HTML unsaved asks me first
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    And I changed the HTML of "Goal bar" in "My Marquee" to "a red bar"
    When I open the Commands page
    Then I am asked "Save your changes to My Marquee?"
    And the page says "You changed the HTML of Goal bar."
    When I answer "Save"
    Then I am told "Saved. My Marquee is updated in OBS."
    And the Commands page opens

  @screen @looks/told-html-not-saved
  Scenario: I am told when my HTML couldn't be saved
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    And I changed the HTML of "Goal bar" in "My Marquee" to "a red bar"
    And my disk is full
    When I press "Save"
    Then I am told "Not saved"
    And the page says "HTML not saved"
    And the editor has "a red bar"

  @screen @looks/told-of-unsaved-html
  Scenario: I am told my unsaved changes are waiting after ShowSteward stopped without warning
    Given I changed the HTML of "Goal bar" in "My Marquee" to "a red bar"
    And ShowSteward crashed
    When I open the HTML of "Goal bar" in "My Marquee"
    Then I am told "Your unsaved changes are still here"
    And the editor has "a red bar"

  @core @looks/unsaved-html-after-crash
  Scenario: Unsaved HTML outlives a crash, theme by theme, until I throw it away
    Given I changed the HTML of "Goal bar" in "My Marquee" to "a red bar"
    And I changed the HTML of "Goal bar" in "Creeper Cosy" to "a blue bar"
    When ShowSteward crashes
    And I start ShowSteward
    Then my unsaved HTML for "Goal bar" in "My Marquee" is "a red bar"
    And on stream, "Goal bar" looks as it did
    When I throw away my changes to "My Marquee"
    Then I have no unsaved HTML in "My Marquee"
    And in the theme "My Marquee", "Goal bar" is drawn with "the built-in HTML"
    And on stream, "Goal bar" looks as it did
    And my unsaved HTML for "Goal bar" in "Creeper Cosy" is "a blue bar"

  @core @looks/where-unsaved-html-goes
  Scenario: Unsaved HTML goes into my backup, and never to anybody else
    Given I changed the HTML of "Goal bar" in "My Marquee" to "a red bar"
    When I make the backup "For me"
    Then my unsaved HTML is in the backup "For me"
    When I save my set-up to the file "For a friend.showsteward-profile"
    Then my unsaved HTML isn't in the file "For a friend.showsteward-profile"

  @screen @real-overlay @looks/names-stay-letters
  Scenario: A viewer's name can't become part of my HTML
    Given my theme "My Marquee" has my own HTML for "Latest follower"
    When a viewer called "<b onclick=x>Kat</b>" follows me
    Then on stream, "Latest follower" says "<b onclick=x>Kat</b>"
    And "<b onclick=x>Kat</b>" isn't bold
    And on stream, "Goal bar" looks as it did
