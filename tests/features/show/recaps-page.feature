Feature: The Recaps page

  Rule: Reading a recap

    @screen @59/recaps-none-yet @show/recaps-page-while-live
    Scenario: Before my first recap, the page says what comes and when
      Given I have 0 recaps
      When I open the Recaps page
      Then the page says:
        | words                                                                                                         |
        | No recaps yet                                                                                                 |
        | When a stream ends, its recap is here: viewers, followers, subs, the moments chat went wild and who to thank. |
      When my stream starts
      Then the page says "This stream's recap is made when it ends."

    @screen @59/recap-as-drawn @show/list-of-past-streams @show/more-people-to-thank
    Scenario: The newest stream is open, with all of it on one page
      Given I have these recaps:
        | day                   | on air         | title                   | category  | people to thank |
        | Wednesday 16 December | 19:00 to 21:00 | Boss fight              | Minecraft | 2               |
        | Friday 18 December    | 19:02 to 22:14 | Building the nether hub | Minecraft | 8               |
      When I open the Recaps page
      Then the list "Past streams" has:
        | day             |
        | Fri 18 December |
        | Wed 16 December |
      And each has its length and new followers
      And the page says:
        | words                                                |
        | Friday 18 December                                   |
        | 19:02 to 22:14 · Building the nether hub · Minecraft |
      And it has the most viewers with the average, new followers, subs with gifts, and donations with bits
      And under them are Moments, To thank and Your show
      When I press "and 3 more"
      Then all 8 people to thank are there

    @screen @show/recaps-cannot-be-read
    Scenario Outline: When my recaps can't be shown, the page says why
      Given <what is wrong>
      When I open the Recaps page
      Then the page says "<words>"
      And the page says "<and>"

      Examples:
        | what is wrong                                           | words                                         | and                                                                                                         |
        | the file "recaps.json" was saved by a newer ShowSteward | Your recaps were saved by a newer ShowSteward | This version won't save over them, so new recaps aren't kept. Update ShowSteward to keep them.              |
        | another program is using the file "recaps.json"         | Your recaps couldn't be read                  | ShowSteward won't save over them, so new recaps aren't kept until it can read them. It keeps trying.        |
        | ShowSteward doesn't answer the page                     | Recaps                                        | Your recaps show here once ShowSteward's background service is running.                                     |

  Rule: Doing something with it

    @screen @59/copy-as-text @show/dots-of-a-recap @show/delete-a-recap
    Scenario: I copy a recap as text, and delete it
      Given I have these recaps:
        | day                   |
        | Wednesday 16 December |
        | Friday 18 December    |
      And I am on the Recaps page
      When I open "Wed 16 December"
      And I press "Copy as text"
      Then I am told "Recap copied"
      And I can paste its day, length, numbers, moments, who to thank and my show, a line each
      When I choose "Delete this recap" in its menu, which has nothing else
      And I answer "Delete"
      Then I am told "Recap deleted"
      And the page says "Friday 18 December"

    @screen @59/post-to-discord @show/recap-says-it-is-on-discord @show/post-a-recap-again
    Scenario: Post to Discord is there once Discord is set up, and asks before it posts again
      Given it is "22:41"
      And Discord isn't set up
      And I have 1 recap
      When I open the Recaps page
      Then the page has no "Post to Discord"
      When I set up Discord
      And I press "Post to Discord"
      Then the page says "Posted to Discord at 22:41"
      When I press "Post again"
      Then I am asked "Post this recap to Discord again?"
      And Discord has 1 post from me
      When I answer "Post again"
      Then Discord has 2 posts from me

  Rule: Recap settings

    @screen @show/recap-settings-at-first @show/recaps-by-keyboard @show/escape-closes-recap-settings
    Scenario: By keyboard, from the buttons of a recap to its settings, and what they start as
      Given Discord is set up
      And I have 1 recap
      When I open the Recaps page
      Then the key "Tab" goes through, in this order:
        | button          |
        | Copy as text    |
        | Post to Discord |
        | Recap settings  |
        | More            |
      When I press "Recap settings"
      Then my settings are:
        | setting                          | is     |
        | Put a marker when chat goes wild | on     |
        | Keep recaps for                  | A year |
      When I press the key "Escape"
      Then the keyboard is on "Recap settings"

    @screen @59/delete-and-shorter-keep @show/no-to-a-shorter-keep @show/shorter-keep-without-a-question
    Scenario: Keeping recaps for less time asks before it deletes any, and asks nothing when none is that old
      Given I have recaps that are 90, 100 and 200 days old
      And I am on the Recaps page
      When I choose "3 months" for "Keep recaps for"
      Then I am asked "Delete 2 recaps older than 3 months?"
      When I press the key "Escape"
      Then I have 3 recaps
      And "Keep recaps for" is set to "A year"
      When I delete the recap that is 200 days old
      And I choose "3 months" for "Keep recaps for"
      Then I am asked "Delete 1 recap older than 3 months?"
      When I answer "Delete"
      Then I have 1 recap
      When I choose "A year" for "Keep recaps for"
      And I choose "3 months" for "Keep recaps for"
      Then I am not asked anything
      And I have 1 recap
      And "Keep recaps for" is set to "3 months"
